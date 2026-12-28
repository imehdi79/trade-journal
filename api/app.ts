import 'reflect-metadata';
import {
  BadRequestException,
  Body,
  Controller,
  type DynamicModule,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Module,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { newYorkClose, type ServerClock } from '../core/clock';
import type { Deal } from '../core/deals';
import { Billing, type PaidPlan, prices, READER, WALLET } from './billing.service';
import { CLOCK, DB, type Db } from './db';
import { type Account, Journal } from './journal.service';
import { bearer, hashOf } from './secrets';
import type { Reader } from './tron';

const whole = (value: unknown): value is number => Number.isSafeInteger(value);
const isDeal = (deal: any): deal is Deal =>
  whole(deal?.ticket) &&
  whole(deal.position) &&
  (deal.entry === 'in' || deal.entry === 'out') &&
  (deal.side === 'buy' || deal.side === 'sell') &&
  typeof deal.symbol === 'string' &&
  deal.symbol.length > 0 &&
  deal.symbol.length <= 32 &&
  whole(deal.volume) &&
  deal.volume > 0 &&
  whole(deal.profit) &&
  whole(deal.commission) &&
  whole(deal.swap) &&
  typeof deal.time === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(deal.time) &&
  !Number.isNaN(Date.parse(`${deal.time}Z`));

const isClock = (clock: any): clock is ServerClock => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: clock.zone });
    return typeof clock.zone === 'string' && whole(clock.ahead) && Math.abs(clock.ahead) <= 14;
  } catch {
    return false;
  }
};

/** What the Expert Advisor talks to: one token, one trading account */
@Controller()
class ExpertController {
  constructor(@Inject(Journal) private readonly journal: Journal) {}

  @Post('deals')
  @HttpCode(200)
  async deals(@Headers('authorization') header: string, @Body('deals') deals: unknown) {
    const account = await this.known(header);
    if (!Array.isArray(deals) || deals.length > 500)
      throw new BadRequestException('deals must be a list of at most 500');
    const wrong = deals.findIndex((deal) => !isDeal(deal));
    if (wrong >= 0) throw new BadRequestException(`deal ${wrong + 1} is not complete`);
    return this.journal.receive(account, deals as Deal[]);
  }

  @Get('calendar')
  async calendar(
    @Headers('authorization') header: string,
    @Query('month') month = '',
    @Query('day') day = 'tehran',
  ) {
    const account = await this.known(header);
    const match = /^(1[34]\d\d)-(0[1-9]|1[0-2])$/.exec(month);
    if (!match) throw new BadRequestException('month looks like 1405-09');
    if (day !== 'tehran' && day !== 'server')
      throw new BadRequestException('day is tehran or server');
    return this.journal.days(account, Number(match[1]), Number(match[2]), day);
  }

  private async known(header: string): Promise<Account> {
    const account = await this.journal.accountOf(bearer(header));
    if (!account) throw new UnauthorizedException();
    return account;
  }
}

/** What the website talks to, on behalf of a signed-in user */
@Controller()
class UserController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly now: () => number,
    @Inject(Journal) private readonly journal: Journal,
    @Inject(Billing) private readonly billing: Billing,
  ) {}

  @Post('accounts')
  async open(@Headers('authorization') header: string, @Body() body: any) {
    const user = await this.user(header);
    const clock = body?.clock ?? newYorkClose;
    if (typeof body?.server !== 'string' || !body.server || !whole(body.login) || !isClock(clock))
      throw new BadRequestException('server, login and a known clock are needed');
    return this.journal.open(user.id, body.server, body.login, clock);
  }

  @Post('accounts/:id/token')
  async renew(@Headers('authorization') header: string, @Param('id', ParseIntPipe) id: number) {
    return this.journal.renew((await this.user(header)).id, id);
  }

  @Post('invoices')
  async invoice(@Headers('authorization') header: string, @Body('plan') plan: PaidPlan) {
    const user = await this.user(header);
    if (!Object.hasOwn(prices, plan ?? '')) throw new BadRequestException('plan is pro or vip');
    return this.billing.invoice(user.id, plan);
  }

  @Post('invoices/:id/hash')
  @HttpCode(200)
  async hash(
    @Headers('authorization') header: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('hash') hash: unknown,
  ) {
    const user = await this.user(header);
    const text = String(hash ?? '')
      .trim()
      .toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(text)) throw new BadRequestException('a hash has 64 hex digits');
    return this.billing.claim(user.id, id, text);
  }

  @Get('admin/payments')
  async waiting(@Headers('authorization') header: string) {
    await this.admin(header);
    return this.billing.waiting();
  }

  @Post('admin/payments/:id/accept')
  @HttpCode(200)
  async accept(@Headers('authorization') header: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.billing.accept((await this.admin(header)).id, id);
  }

  private async user(header: string): Promise<{ id: number; is_admin: boolean }> {
    const [user] = await this.db.query<{ id: number; is_admin: boolean }>(
      `select u.id, u.is_admin from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > $2`,
      [hashOf(bearer(header)), new Date(this.now())],
    );
    if (!user) throw new UnauthorizedException();
    return user;
  }

  private async admin(header: string) {
    const user = await this.user(header);
    if (!user.is_admin) throw new ForbiddenException();
    return user;
  }
}

@Controller('health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async health() {
    await this.db.query('select 1');
    return { ok: true };
  }
}

export interface Outside {
  db: Db;
  look: Reader;
  wallet: string;
  clock?: () => number;
}

@Module({})
export class AppModule {
  static with({ db, look, wallet, clock = Date.now }: Outside): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, ExpertController, UserController],
      providers: [
        { provide: DB, useValue: db },
        { provide: CLOCK, useValue: clock },
        { provide: READER, useValue: look },
        { provide: WALLET, useValue: wallet },
        Journal,
        Billing,
      ],
    };
  }
}
