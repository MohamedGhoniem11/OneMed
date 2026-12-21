// Do not infer the safety of an existing database from its filename or environment.
console.error("OneMed will not seed or reset the configured store. Use npm run dev:demo to initialize the isolated showcase, or npm run dev:demo -- --temporary for a fresh disposable copy.");
process.exitCode = 1;
