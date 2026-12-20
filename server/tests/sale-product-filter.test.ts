import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { withSaleFixture } from './support/sale-harness.js';
import { productRoutes } from '../src/modules/products/routes.js';
import { ProductService } from '../src/modules/products/service.js';
import { PostgresProductRepository } from '../src/modules/products/repository.js';
import { toErrorResponse } from '../src/errors/index.js';

describe('Product list query contract', () => {
  it('rejects the retired dataClass key with the ordinary 400 and keeps tenant-scoped defaults', async () => {
    await withSaleFixture(async (f) => {
      const app = Fastify();
      app.setErrorHandler((error, _request, reply) => {
        const r = toErrorResponse(error); return reply.code(r.statusCode).send(r.body);
      });
      await app.register(productRoutes, { prefix: '/api', service: new ProductService(new PostgresProductRepository(f.pool)),
        authenticate: async (request) => { request.currentUser = { ...f.staff } as never; } });
      try {
        for (const value of ['BUSINESS', 'DEMO', 'all', 'business']) {
          const response = await app.inject('/api/products?dataClass=' + value);
          expect(response.statusCode).toBe(400);
          expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
        }
        const response = await app.inject('/api/products?status=active&limit=1&offset=1');
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ total: 2, limit: 1, offset: 1 });
        expect(response.json().items[0].id).toBe(f.products[0]);
        const defaultPage = (await app.inject('/api/products?status=active')).json();
        expect(defaultPage.total).toBe(2);
      } finally { await app.close(); }
    });
  });
});
