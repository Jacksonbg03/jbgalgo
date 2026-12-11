// Runs a backend script against Atlas without the DNS TXT lookup that mongodb+srv:// needs.
// Some networks (and DNS servers) time out on TXT lookups ("queryTxt ETIMEOUT"); SRV lookups still work.
// This resolves the SRV hosts, asks one of them which host is the primary, and sets DB_URL to a direct
// mongodb:// URL to that primary before running the script.
// Usage (from the backend folder): node scripts/directMongo.js seedProblems.js --set <name> --deadline "YYYY-MM-DD HH:MM"
import dns from "node:dns/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ quiet: true });
const srv = new URL(process.env.DB_URL);
if (srv.protocol !== "mongodb+srv:") throw new Error("DB_URL is not a mongodb+srv:// URL; run the script directly");

const records = await dns.resolveSrv(`_mongodb._tcp.${srv.hostname}`);
const hosts = records.map((r) => `${r.name}:${r.port}`);
const auth = `${srv.username}:${srv.password}@`;
const db = srv.pathname || "/";

const probe = await mongoose
  .createConnection(`mongodb://${auth}${hosts[0]}${db}?tls=true&authSource=admin&directConnection=true`, { serverSelectionTimeoutMS: 15000 })
  .asPromise();
const hello = await probe.db.admin().command({ hello: 1 });
await probe.close();

const params = new URLSearchParams(srv.search);
params.set("tls", "true");
params.set("authSource", "admin");
params.set("directConnection", "true");
process.env.DB_URL = `mongodb://${auth}${hello.primary || hosts[0]}${db}?${params}`;
console.log(`(connected directly to the primary of replica set ${hello.setName})`);

const [script, ...args] = process.argv.slice(2);
process.argv = [process.argv[0], script, ...args];
await import(pathToFileURL(path.resolve(script)).href);
