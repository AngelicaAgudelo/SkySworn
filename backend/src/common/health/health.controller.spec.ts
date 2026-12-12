import type { Response } from 'express';
import type { HealthResponse } from '@skysworn/shared';
import { HealthController } from './health.controller';
import type { HealthService } from './health.service';

function build(result: HealthResponse) {
  const service = { check: jest.fn().mockResolvedValue(result) } as unknown as HealthService;
  const res = { status: jest.fn() } as unknown as Response;
  return { controller: new HealthController(service), res };
}

describe('HealthController', () => {
  it('responde 503 si alguna dependencia está caída', async () => {
    const body: HealthResponse = { status: 'error', postgres: 'down', redis: 'up' };
    const { controller, res } = build(body);
    await expect(controller.check(res)).resolves.toEqual(body);
    expect(res.status).toHaveBeenCalledWith(503);
  });

  it('no altera el código (200) cuando todo está arriba', async () => {
    const { controller, res } = build({ status: 'ok', postgres: 'up', redis: 'up' });
    await controller.check(res);
    expect(res.status).not.toHaveBeenCalled();
  });
});
