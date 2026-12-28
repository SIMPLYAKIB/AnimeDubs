import Fs from 'fs'
import { RunDubsWorker } from './utils/dubs.js'

const Result = await RunDubsWorker()

let Summary = `No dub list changes (${Result.LanguageCount} languages)`

if (Result.Changed) {
    Summary = `Updated ${Result.UpdatedFiles.length} language file(s) (+${Result.Added} added, ${Result.Updated} updated, ${Result.Removed} removed)`
} else if (Result.TracksChanged) {
    Summary = `Updated data/tracks.json (${Result.LanguageCount} languages)`
}

Fs.writeFileSync('changes.txt', Summary)
console.log(Summary)
