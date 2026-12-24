import { idebRanking, saebRanking, schoolCountRanking, flowBrasil } from '@senadotracker/db';
import { webPostgresPool } from '@/lib/postgres-pool';

/** Facade mínimo e isolado do resto de `lib/education/` (um módulo bem mais pesado, feito pra
 * renderizar página) -- a Aurora só precisa destes rankings/fatos, não de todo o grafo de dependências de
 * `education/load.ts`. */
export const loadIdebRanking = (o: Parameters<typeof idebRanking>[1]) => idebRanking(webPostgresPool(), o);
export const loadSaebRanking = (o: Parameters<typeof saebRanking>[1]) => saebRanking(webPostgresPool(), o);
export const loadSchoolCountRanking = (o: Parameters<typeof schoolCountRanking>[1]) => schoolCountRanking(webPostgresPool(), o);
export const loadFlowBrasil = (o: Parameters<typeof flowBrasil>[1]) => flowBrasil(webPostgresPool(), o);
