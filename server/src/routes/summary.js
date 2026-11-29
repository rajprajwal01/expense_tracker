import { Router } from 'express';
import { h, parse } from '../lib/http.js';
import { monthOf, todayStr } from '../lib/dates.js';
import { buildSummary } from '../lib/summary.js';
import { summaryQuerySchema } from '../lib/validation.js';

const router = Router();

router.get(
  '/',
  h(async (req, res) => {
    const { month } = parse(summaryQuerySchema, req.query);
    const today = todayStr();
    res.json(await buildSummary(req.user.id, month ?? monthOf(today), today));
  }),
);

export default router;
