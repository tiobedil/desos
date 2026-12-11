#!/usr/bin/env node
import { main } from "../src/cli.js";

// `thumbnails` is a script of its own that reads process.argv, so it is handed over as it is.
const code = await main(process.argv.slice(2));
process.exitCode = code;
