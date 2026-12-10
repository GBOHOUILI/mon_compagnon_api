import { Controller, Get, type INestApplication, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { configureApp } from '../src/core/bootstrap.js';
import { Public } from '../src/core/common/auth/public.decorator.js';

@Controller('test-ip')
class EchoIpController {
  @Public()
  @Get()
  ip(@Req() req: Request) {
    return { ip: req.ip };
  }
}

// The configuration is read when AppModule is first imported: set it before.
process.env.TRUST_PROXY = '1';
const { AppModule } = await import('../src/app.module.js');

describe('client address behind a proxy (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [EchoIpController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    delete process.env.TRUST_PROXY;
  });

  it('reads the visitor from X-Forwarded-For with one trusted proxy', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/test-ip')
      .set('X-Forwarded-For', '203.0.113.7')
      .expect(200);
    expect(body.ip).toBe('203.0.113.7');
  });
});
