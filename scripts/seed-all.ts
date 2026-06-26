import "../src/db/database.js";
import { runBootstrap } from "../src/services/bootstrap.js";

const result = runBootstrap(true);
console.log("Seed complete:", result);