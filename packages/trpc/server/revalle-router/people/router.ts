import { router } from '../../trpc';
import { organizeByHrRouter } from './organize-by-hr';
import { getPersonRoute, listPeopleRoute, savePersonRoute, useHrRoute } from './people';

/** REVALLE (v.27): página Pessoas do admin. Cada grupo de rotas no seu arquivo. */
export const peopleRouter = router({
  organizeByHr: organizeByHrRouter,
  list: listPeopleRoute,
  get: getPersonRoute,
  save: savePersonRoute,
  useHr: useHrRoute,
});
