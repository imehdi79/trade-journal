import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app';
import { migrate, openDb } from './db';
import { tron } from './tron';

const wallet = process.env.USDT_ADDRESS;
if (!wallet) throw new Error('USDT_ADDRESS is the Tron address that receives the payments');

const db = openDb();
await migrate(db);
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule.with({ db, wallet, look: tron({ key: process.env.TRONGRID_KEY }) }),
  new FastifyAdapter({ bodyLimit: 262_144 }),
);
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
