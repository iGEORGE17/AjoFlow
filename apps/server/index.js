// Vercel entry point for the API server.
//
// Vercel looks for src/main, src/app, src/index or src/server (then the same
// names in the package root) and compiles that file with its own toolchain.
// NestJS needs TypeScript's decorator metadata for dependency injection and
// request validation, and a compiler that doesn't emit it produces a server
// that crashes on startup. TypeScript 7 has no JavaScript API for build tools
// to compile with, so this repo can't rely on Vercel's compiler emitting it.
//
// So the TypeScript entry is src/bootstrap.ts (not a name Vercel looks for),
// and this file runs the tsc build in dist/, the same output CI tests.
import "./dist/bootstrap.js";
