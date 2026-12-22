import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// HTTP server kerak emas: bot long polling orqali ishlaydi
const app = await NestFactory.createApplicationContext(AppModule);
app.enableShutdownHooks();
