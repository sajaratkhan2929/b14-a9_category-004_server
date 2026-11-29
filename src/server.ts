import app from "./app.js";
import { env } from "./config/env.js";

app.listen(env.port, () => {
  console.log(`WedPlan server running on port ${env.port}`);
});