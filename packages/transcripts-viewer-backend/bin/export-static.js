#!/usr/bin/env node
import {exportStatic} from '../lib/static-export.js'
const [directory, output] = process.argv.slice(2)
if (!directory || !output) throw Error('Usage: node bin/export-static.js PREPARED_BANK OUTPUT_DIRECTORY')
await exportStatic(directory, output)
