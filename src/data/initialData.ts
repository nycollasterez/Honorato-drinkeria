import { Product, BottleItem, Comanda, DailyClosingReport } from '../types';

export const MENU_CATEGORIES_ORDER = [
  { key: 'doses', label: 'Novidades' },
  { key: 'autorais', label: 'Autorais' },
  { key: 'contemporaneos', label: 'Contemporâneos' },
  { key: 'classicos', label: 'Clássicos' },
  { key: 'sem_alcool', label: 'Sem Álcool' },
  { key: 'experiencias', label: 'Experiências' },
] as const;

export const CATEGORY_LABELS: Record<string, string> = {
  doses: 'Novidades',
  autorais: 'Autorais',
  contemporaneos: 'Contemporâneos',
  classicos: 'Clássicos',
  sem_alcool: 'Sem Álcool',
  experiencias: 'Experiências',
  cervejas: 'Cervejas Artesanais',
  vinhos: 'Vinhos & Espumantes',
  petiscos: 'Petiscos & Tábuas',
};

export const INITIAL_BOTTLES: BottleItem[] = [];

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_COMANDAS: Comanda[] = [];

export const INITIAL_CLOSING_REPORTS: DailyClosingReport[] = [];
