import { config } from './config.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(config.port, config.host, () => {
  console.log(`Expense tracker API listening on http://${config.host}:${config.port}`);
  if (!config.allowSignup) console.log('Sign-ups are disabled (ALLOW_SIGNUP=false).');
});
