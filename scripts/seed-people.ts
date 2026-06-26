import "../src/db/database.js";
import { runBootstrap } from "../src/services/bootstrap.js";

runBootstrap(true);
console.log("People seeded via bootstrap");