import Fs from 'fs'
import Path from 'path'

export const DataDir = './data'
export const PartialDir = Path.join(DataDir, 'partial')
export const TracksPath = Path.join(DataDir, 'tracks.json')

export const MappingsUrl = 'https://raw.githubusercontent.com/SIMPLYAKIB/AnimeMappings/refs/heads/main/data/mappings.json'

const MyDubListCountsListUrl = 'https://api.github.com/repos/Joelis57/MyDubList/contents/dubs/counts'
const MyDubListCountsBase = 'https://raw.githubusercontent.com/Joelis57/MyDubList/main/dubs/counts'

// Japanese is original audio (not a dub). Empty languages (like Lithuanian) are skipped automatically.
const ExcludedLanguages = new Set(['japanese'])

export const Sources = {
    Mappings: MappingsUrl,
    MyDubListList: MyDubListCountsListUrl,
    MyDubListCounts: LangKey => `${MyDubListCountsBase}/dubbed_${LangKey}.json`,
    MalDubs: 'https://raw.githubusercontent.com/MAL-Dubs/MAL-Dubs/main/data/dubInfo.json'
}

function NowUnixSeconds() {
    return Math.floor(Date.now() / 1_000)
}

export function ToPositiveInt(Value) {
    if (Value === null || Value === undefined || Value === '') return null
    const Num = Number(Value)
    return Number.isInteger(Num) && Num > 0 ? Num : null
}

export function FormatLanguageName(LangKey) {
    return String(LangKey)
        .split(/[-_\s]+/)
        .filter(Boolean)
        .map(Part => Part.charAt(0).toUpperCase() + Part.slice(1).toLowerCase())
        .join('')
}

/**
 * Dynamically extracts language keys from MyDubList's dubbed_<lang>.json file list.
 */
export function ParseLanguagesFromDirectory(Items) {
    if (!Array.isArray(Items)) return []

    const Seen = new Set()
    const Discovered = []

    for (const Item of Items) {
        if (!Item || typeof Item.name !== 'string') continue
        const Match = Item.name.match(/^dubbed_([a-z0-9_-]+)\.json$/i)
        if (!Match) continue

        const Key = Match[1].toLowerCase()
        if (ExcludedLanguages.has(Key) || Seen.has(Key)) continue

        Seen.add(Key)
        Discovered.push({ Key, Name: FormatLanguageName(Key) })
    }

    Discovered.sort((A, B) => A.Key.localeCompare(B.Key))
    return Discovered
}

/**
 * Builds fast MAL ID and AniList ID lookup maps from SIMPLYAKIB/AnimeMappings.
 * When duplicate entries exist for the same ID, prefers the entry that has both IDs.
 */
export function BuildMappingsLookup(MappingsList) {
    const ByMal = new Map()
    const ByAniList = new Map()

    if (!Array.isArray(MappingsList)) return { ByMal, ByAniList }

    for (const Item of MappingsList) {
        if (!Item || typeof Item !== 'object' || 'LastUpdated' in Item) continue

        const MalId = ToPositiveInt(Item.MyAnimeListId)
        const AniListId = ToPositiveInt(Item.AniListId)

        if (MalId !== null) {
            const Existing = ByMal.get(MalId)
            if (!Existing || (Existing.AniListId === null && AniListId !== null)) {
                ByMal.set(MalId, { AniListId: AniListId, MyAnimeListId: MalId })
            }
        }

        if (AniListId !== null) {
            const Existing = ByAniList.get(AniListId)
            if (!Existing || (Existing.MyAnimeListId === null && MalId !== null)) {
                ByAniList.set(AniListId, { AniListId: AniListId, MyAnimeListId: MalId })
            }
        }
    }

    return { ByMal, ByAniList }
}

/**
 * Maps a raw MAL ID or AniList ID strictly using SIMPLYAKIB/AnimeMappings.
 * Never calls AniList or any external API when an ID is missing from mappings.
 */
export function MapToEntry({ MalId = null, AniListId = null }, Lookup) {
    const M = ToPositiveInt(MalId)
    const A = ToPositiveInt(AniListId)

    if (M !== null) {
        const Found = Lookup.ByMal.get(M)
        if (Found) return { AniListId: Found.AniListId, MyAnimeListId: Found.MyAnimeListId }
        return { AniListId: A, MyAnimeListId: M }
    }

    if (A !== null) {
        const Found = Lookup.ByAniList.get(A)
        if (Found) return { AniListId: Found.AniListId, MyAnimeListId: Found.MyAnimeListId }
        return { AniListId: A, MyAnimeListId: null }
    }

    return null
}

/**
 * Deduplicates and sorts entries by AniListId first, then MyAnimeListId.
 */
export function DedupeAndSort(Entries) {
    const Seen = new Set()
    const Unique = []

    for (const Entry of Entries) {
        if (!Entry) continue
        const Key = `${Entry.AniListId ?? 'null'}:${Entry.MyAnimeListId ?? 'null'}`
        if (Seen.has(Key)) continue
        Seen.add(Key)
        Unique.push({
            AniListId: Entry.AniListId ?? null,
            MyAnimeListId: Entry.MyAnimeListId ?? null
        })
    }

    const NumCmp = (A, B) => (A ?? Infinity) - (B ?? Infinity)
    Unique.sort((A, B) => NumCmp(A.AniListId, B.AniListId) || NumCmp(A.MyAnimeListId, B.MyAnimeListId))
    return Unique
}

/**
 * Final pass: refreshes every entry's AniListId and MyAnimeListId against
 * the latest SIMPLYAKIB/AnimeMappings lookup. Never calls external APIs.
 * If a MyAnimeListId disappeared from mappings, checks the cached AniListId
 * from PreviousEntries so renamed MyAnimeListIds still update cleanly.
 */
export function SyncEntriesWithMappings(Entries, Lookup, PreviousEntries = []) {
    const CachedAniListByMal = new Map()
    for (const Prev of PreviousEntries) {
        if (!Prev) continue
        const M = ToPositiveInt(Prev.MyAnimeListId)
        const A = ToPositiveInt(Prev.AniListId)
        if (M !== null && A !== null && !CachedAniListByMal.has(M)) {
            CachedAniListByMal.set(M, A)
        }
    }

    const Synced = []

    for (const Entry of Entries) {
        if (!Entry) continue
        const M = ToPositiveInt(Entry.MyAnimeListId)
        const A = ToPositiveInt(Entry.AniListId)

        if (M !== null && Lookup.ByMal.has(M)) {
            const Found = Lookup.ByMal.get(M)
            Synced.push({ AniListId: Found.AniListId, MyAnimeListId: Found.MyAnimeListId })
        } else if (A !== null && Lookup.ByAniList.has(A)) {
            const Found = Lookup.ByAniList.get(A)
            Synced.push({ AniListId: Found.AniListId, MyAnimeListId: Found.MyAnimeListId })
        } else if (A === null && M !== null && CachedAniListByMal.has(M)) {
            const CachedAniListId = CachedAniListByMal.get(M)
            if (Lookup.ByAniList.has(CachedAniListId)) {
                const Found = Lookup.ByAniList.get(CachedAniListId)
                Synced.push({ AniListId: Found.AniListId, MyAnimeListId: Found.MyAnimeListId })
            } else {
                Synced.push({ AniListId: CachedAniListId, MyAnimeListId: M })
            }
        } else {
            Synced.push({ AniListId: A, MyAnimeListId: M })
        }
    }

    return Synced
}

/**
 * Removes any entry that exists in PartialEntries so partial IDs live only in data/partial/.
 */
export function ExcludePartialEntries(FullEntries, PartialEntries) {
    if (!PartialEntries.length) return FullEntries

    const PartialMals = new Set()
    const PartialAniLists = new Set()

    for (const Entry of PartialEntries) {
        if (Entry.MyAnimeListId !== null) PartialMals.add(Entry.MyAnimeListId)
        if (Entry.AniListId !== null) PartialAniLists.add(Entry.AniListId)
    }

    return FullEntries.filter(Entry => {
        if (Entry.MyAnimeListId !== null && PartialMals.has(Entry.MyAnimeListId)) return false
        if (Entry.AniListId !== null && PartialAniLists.has(Entry.AniListId)) return false
        return true
    })
}

/**
 * Compares cached previous entries and fresh entries one-by-one.
 * Pass 1 matches identical pairs; Pass 2 matches updated entries by
 * MyAnimeListId or AniListId so ID updates are counted as Updated.
 */
export function DiffEntries(FreshEntries, PreviousEntries) {
    const MatchedOld = new Set()
    const MatchedFresh = new Set()

    // Pass 1: exact pair matches (unchanged)
    const OldByPair = new Map()
    for (let I = 0; I < PreviousEntries.length; I++) {
        const Old = PreviousEntries[I]
        const Key = `${Old.AniListId ?? 'null'}:${Old.MyAnimeListId ?? 'null'}`
        if (!OldByPair.has(Key)) OldByPair.set(Key, [])
        OldByPair.get(Key).push(I)
    }

    for (let F = 0; F < FreshEntries.length; F++) {
        const Fresh = FreshEntries[F]
        const Key = `${Fresh.AniListId ?? 'null'}:${Fresh.MyAnimeListId ?? 'null'}`
        const Bucket = OldByPair.get(Key)
        if (!Bucket) continue
        while (Bucket.length > 0) {
            const OldIdx = Bucket.shift()
            if (!MatchedOld.has(OldIdx)) {
                MatchedOld.add(OldIdx)
                MatchedFresh.add(F)
                break
            }
        }
    }

    // Pass 2: match changed entries by MyAnimeListId first, then AniListId
    const OldByMal = new Map()
    const OldByAniList = new Map()
    for (let I = 0; I < PreviousEntries.length; I++) {
        if (MatchedOld.has(I)) continue
        const Old = PreviousEntries[I]
        if (Old.MyAnimeListId !== null && !OldByMal.has(Old.MyAnimeListId)) {
            OldByMal.set(Old.MyAnimeListId, I)
        }
        if (Old.AniListId !== null && !OldByAniList.has(Old.AniListId)) {
            OldByAniList.set(Old.AniListId, I)
        }
    }

    let Updated = 0
    for (let F = 0; F < FreshEntries.length; F++) {
        if (MatchedFresh.has(F)) continue
        const Fresh = FreshEntries[F]

        const Candidates = [
            Fresh.MyAnimeListId !== null ? OldByMal.get(Fresh.MyAnimeListId) : undefined,
            Fresh.AniListId !== null ? OldByAniList.get(Fresh.AniListId) : undefined
        ]

        for (const OldIdx of Candidates) {
            if (OldIdx === undefined || MatchedOld.has(OldIdx)) continue
            MatchedOld.add(OldIdx)
            MatchedFresh.add(F)
            Updated++
            break
        }
    }

    const Added = FreshEntries.length - MatchedFresh.size
    const Removed = PreviousEntries.length - MatchedOld.size

    return {
        Entries: FreshEntries,
        Changed: Added > 0 || Updated > 0 || Removed > 0,
        Added,
        Updated,
        Removed
    }
}

export function ExtractMalIdsFromMyDubListCounts(Data) {
    if (!Data || typeof Data !== 'object' || Array.isArray(Data)) return []
    const Ids = []
    for (const [Key, Count] of Object.entries(Data)) {
        if (!/^\d+$/.test(Key)) continue
        if (typeof Count !== 'number' || !Number.isFinite(Count) || Count <= 0) continue
        const MalId = ToPositiveInt(Key)
        if (MalId !== null) Ids.push(MalId)
    }
    return Ids
}

export function ExtractPartialMalIdsFromMyDubList(Data) {
    if (!Data || typeof Data !== 'object' || !Array.isArray(Data.partial)) return []
    return Data.partial.map(ToPositiveInt).filter(Id => Id !== null)
}

export function ExtractMalIdsFromMalDubInfo(Data) {
    if (!Data || typeof Data !== 'object' || !Array.isArray(Data.dubbed)) return []
    return Data.dubbed.map(ToPositiveInt).filter(Id => Id !== null)
}

export function ExtractIncompleteMalIdsFromMalDubInfo(Data) {
    if (!Data || typeof Data !== 'object' || !Array.isArray(Data.incomplete)) return []
    return Data.incomplete.map(ToPositiveInt).filter(Id => Id !== null)
}

export function BuildTracksSummary(LanguageResults) {
    const Sorted = [...LanguageResults].sort((A, B) => {
        if (B.Entries.length !== A.Entries.length) return B.Entries.length - A.Entries.length
        return A.Lang.Name.localeCompare(B.Lang.Name)
    })

    const Tracks = {}
    for (const { Lang, Entries } of Sorted) {
        Tracks[Lang.Name] = Entries.length
    }

    return Tracks
}

function ReadExistingLanguageEntries(FilePath) {
    if (!Fs.existsSync(FilePath)) return []
    try {
        const Raw = JSON.parse(Fs.readFileSync(FilePath, 'utf8'))
        if (!Array.isArray(Raw)) return []
        return Raw
            .filter(Item => Item && typeof Item === 'object' && !('LastUpdated' in Item))
            .map(Item => ({
                AniListId: ToPositiveInt(Item.AniListId),
                MyAnimeListId: ToPositiveInt(Item.MyAnimeListId)
            }))
    } catch {
        return []
    }
}

function ReadExistingTracks(FilePath = TracksPath) {
    if (!Fs.existsSync(FilePath)) return null
    try {
        return JSON.parse(Fs.readFileSync(FilePath, 'utf8'))
    } catch {
        return null
    }
}

async function FetchJson(Label, Url, { Required = false } = {}) {
    try {
        const Res = await fetch(Url, { headers: { 'User-Agent': 'AnimeDubsBot/1.0' } })
        if (!Res.ok) throw new Error(`HTTP ${Res.status}`)
        return await Res.json()
    } catch (Err) {
        if (Required) throw new Error(`Failed to download ${Label}: ${Err.message}`)
        console.warn(`Warning: Skipping ${Label} (${Err.message})`)
        return null
    }
}

function BuildFinalEntries(RawMalIds, Lookup, PreviousEntries) {
    const MappedEntries = RawMalIds
        .map(MalId => MapToEntry({ MalId }, Lookup))
        .filter(Boolean)

    // Final end-of-process ID sync against the latest SIMPLYAKIB/AnimeMappings
    // so any AniListId or MyAnimeListId updates apply without creating duplicates.
    const SyncedEntries = SyncEntriesWithMappings(MappedEntries, Lookup, PreviousEntries)
    return DedupeAndSort(SyncedEntries)
}

export async function RunDubsWorker() {
    console.log('Downloading SIMPLYAKIB/AnimeMappings, MyDubList language list, and MAL-Dubs...')

    const [
        MappingsData,
        MyDubListDirectory,
        MalDubsData
    ] = await Promise.all([
        FetchJson('SIMPLYAKIB/AnimeMappings', Sources.Mappings, { Required: true }),
        FetchJson('MyDubList language directory', Sources.MyDubListList, { Required: true }),
        FetchJson('MAL-Dubs (English)', Sources.MalDubs)
    ])

    const Languages = ParseLanguagesFromDirectory(MyDubListDirectory)
    if (!Languages.some(Lang => Lang.Key === 'english')) {
        Languages.unshift({ Key: 'english', Name: 'English' })
    }

    const MyDubListCountsData = await Promise.all(
        Languages.map(Lang => FetchJson(`MyDubList counts (${Lang.Name})`, Sources.MyDubListCounts(Lang.Key)))
    )

    const Lookup = BuildMappingsLookup(MappingsData)
    console.log(`Loaded mappings lookup (${Lookup.ByMal.size} MAL IDs, ${Lookup.ByAniList.size} AniList IDs).`)
    console.log(`Discovered ${Languages.length} dynamic language(s) from MyDubList.`)

    // MAL-Dubs is strictly English only (dubbed -> main, incomplete -> partial).
    const MalDubsFullIds = ExtractMalIdsFromMalDubInfo(MalDubsData)
    const MalDubsIncompleteIds = ExtractIncompleteMalIdsFromMalDubInfo(MalDubsData)

    const UpdatedFiles = []
    const LanguageResults = []
    const PendingWrites = []
    let TotalAdded = 0
    let TotalUpdated = 0
    let TotalRemoved = 0
    const Timestamp = NowUnixSeconds()

    // Process and prepare all files in memory first.
    // Nothing on disk is modified until every language succeeds.
    for (let I = 0; I < Languages.length; I++) {
        const Lang = Languages[I]
        const IsEnglish = Lang.Key === 'english'

        const FullFilePath = Path.join(DataDir, `${Lang.Key}.json`)
        const FullPreviousEntries = ReadExistingLanguageEntries(FullFilePath)
        const FullFileMissing = !Fs.existsSync(FullFilePath)

        const PartialFilePath = Path.join(PartialDir, `${Lang.Key}.json`)
        const PartialPreviousEntries = ReadExistingLanguageEntries(PartialFilePath)
        const PartialFileMissing = !Fs.existsSync(PartialFilePath)

        const MyDubListMissing = MyDubListCountsData[I] === null
        const MalDubsMissingForEnglish = IsEnglish && MalDubsData === null

        if ((MyDubListMissing && !FullFileMissing) || MalDubsMissingForEnglish) {
            console.warn(`Warning: Skipping ${Lang.Key}.json update because a source failed to download.`)
            if (!FullFileMissing) {
                LanguageResults.push({ Lang, Entries: FullPreviousEntries })
            }
            continue
        }

        const RawPartialMalIds = [
            ...ExtractPartialMalIdsFromMyDubList(MyDubListCountsData[I]),
            ...(IsEnglish ? MalDubsIncompleteIds : [])
        ]

        const RawFullMalIds = [
            ...ExtractMalIdsFromMyDubListCounts(MyDubListCountsData[I]),
            ...(IsEnglish ? MalDubsFullIds : [])
        ]

        const PartialEntries = BuildFinalEntries(RawPartialMalIds, Lookup, PartialPreviousEntries)
        const AllFullEntries = BuildFinalEntries(RawFullMalIds, Lookup, FullPreviousEntries)
        // Partial / incomplete IDs belong ONLY in data/partial/<lang>.json.
        const FullEntries = ExcludePartialEntries(AllFullEntries, PartialEntries)

        // Write partial file only when it has entries (or already exists on disk).
        if (PartialEntries.length > 0 || !PartialFileMissing) {
            const PartialDiff = DiffEntries(PartialEntries, PartialPreviousEntries)
            if (PartialDiff.Changed || PartialFileMissing) {
                const PartialOutput = [...PartialDiff.Entries, { LastUpdated: Timestamp }]
                PendingWrites.push({
                    Label: `data/partial/${Lang.Key}.json`,
                    FilePath: PartialFilePath,
                    Dir: PartialDir,
                    Content: JSON.stringify(PartialOutput, null, 2),
                    Diff: PartialDiff
                })
                UpdatedFiles.push(`partial/${Lang.Key}.json`)
                TotalAdded += PartialDiff.Added
                TotalUpdated += PartialDiff.Updated
                TotalRemoved += PartialDiff.Removed
            }
        }

        // Write main language file only when it has entries (or already exists on disk).
        if (FullEntries.length > 0 || !FullFileMissing) {
            const FullDiff = DiffEntries(FullEntries, FullPreviousEntries)
            if (FullDiff.Changed || FullFileMissing) {
                const FullOutput = [...FullDiff.Entries, { LastUpdated: Timestamp }]
                PendingWrites.push({
                    Label: `data/${Lang.Key}.json`,
                    FilePath: FullFilePath,
                    Dir: DataDir,
                    Content: JSON.stringify(FullOutput, null, 2),
                    Diff: FullDiff
                })
                UpdatedFiles.push(`${Lang.Key}.json`)
                TotalAdded += FullDiff.Added
                TotalUpdated += FullDiff.Updated
                TotalRemoved += FullDiff.Removed
            }

            LanguageResults.push({ Lang, Entries: FullDiff.Entries })
        }
    }

    const Tracks = BuildTracksSummary(LanguageResults)
    const TracksContent = JSON.stringify(Tracks, null, 2)
    const PreviousTracks = ReadExistingTracks(TracksPath)
    const TracksChanged = !Fs.existsSync(TracksPath) ||
        TracksContent !== JSON.stringify(PreviousTracks, null, 2)

    // Final write step: overwrite each changed file once at the very end.
    for (const Item of PendingWrites) {
        Fs.mkdirSync(Item.Dir, { recursive: true })
        Fs.writeFileSync(Item.FilePath, Item.Content)
        console.log(`Updated ${Item.Label} (${Item.Diff.Entries.length} entries | +${Item.Diff.Added} ~${Item.Diff.Updated} -${Item.Diff.Removed})`)
    }

    if (TracksChanged) {
        Fs.mkdirSync(DataDir, { recursive: true })
        Fs.writeFileSync(TracksPath, TracksContent)
        console.log(`Updated data/tracks.json (${Object.keys(Tracks).length} languages).`)
    }

    return {
        Changed: UpdatedFiles.length > 0,
        TracksChanged,
        UpdatedFiles,
        Added: TotalAdded,
        Updated: TotalUpdated,
        Removed: TotalRemoved,
        LanguageCount: Object.keys(Tracks).length,
        Tracks
    }
}
