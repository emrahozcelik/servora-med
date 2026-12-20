import { listProducts, type ProductFilters } from '../services/products-api';

export const loadSaleProducts = (filters: ProductFilters) => listProducts({ ...filters, status: 'active' });
