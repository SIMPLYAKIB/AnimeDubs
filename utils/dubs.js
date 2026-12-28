import Fs from 'fs'
import Path from 'path'

export const DataDir = './data'
export const TracksPath = Path.join(DataDir, 'tracks.json')

export const MappingsUrl = 'https://raw.githubusercontent.com/SIMPLYAKIB/AnimeMappings/refs/heads/main/data/mappings.json'

const MyDubListBase = 'https://raw.githubusercontent.com/Joelis57/MyDubList/main/dubs/confidence/low'

// Ordered by global anime dub popularity (most popular first).
// Japanese is intentionally excluded because it is original audio, not a dub.
export const Languages = [
    { Key: 'english', Name: 'English' },
    { Key: 'spanish', Name: 'Spanish' },
    { Key: 'hindi', Name: 'Hindi' },
    { Key: 'portuguese', Name: 'Portuguese' },
    { Key: 'french', Name: 'French' },
    { Key: 'german', Name: 'German' },
    { Key: 'italian', Name: 'Italian' },
    { Key: 'russian', Name: 'Russian' },
    { Key: 'arabic', Name: 'Arabic' },
    { Key: 'chinese', Name: 'Chinese' },
    { Key: 'korean', Name: 'Korean' },
    { Key: 'indonesian', Name: 'Indonesian' },
    { Key: 'thai', Name: 'Thai' },
    { Key: 'tagalog', Name: 'Tagalog' },
    { Key: 'polish', Name: 'Polish' },
    { Key: 'turkish', Name: 'Turkish' },
    { Key: 'vietnamese', Name: 'Vietnamese' },
    { Key: 'hungarian', Name: 'Hungarian' },
    { Key: 'hebrew', Name: 'Hebrew' },
    { Key: 'dutch', Name: 'Dutch' },
    { Key: 'swedish', Name: 'Swedish' },
    { Key: 'norwegian', Name: 'Norwegian' },
    { Key: 'danish', Name: 'Danish' },
    { Key: 'finnish', Name: 'Finnish' },
    { Key: 'catalan', Name: 'Catalan' }
]

export const Sources = {
    Mappings: MappingsUrl,
    MyDubList: LangKey => `${MyDubListBase}/dubbed_${LangKey}.json`,
    MalDubs: 'https://raw.githubusercontent.com/MAL-Dubs/MAL-Dubs/main/data/dubInfo.json',
    MalLatinoDubs: 'https://raw.githubusercontent.com/Leviatarius/MAL-Doblajes-Latinos/main/data/dubInfo.json',
    MalGerDubs: 'https://raw.githubusercontent.com/Funami580/MAL-GerDubs/main/data/dubInfo.json',
    Malibria: 'https://raw.githubusercontent.com/qt-kaneko/MALibria/db/mapped.json',
    MalToAnilibria: 'https://raw.githubusercontent.com/notwindstone/MALToAnything/main/anilibria/anilibria-mapped.json'
}

function NowUnixSeconds() {
    return Math.floor(Date.now() / 1_000)
}

export function ToPositiveInt(Value) {
    if (Value === null || Value === undefined || Value === '') return null
    const Num = Number(Value)
    return Number.isInteger(Num) && Num > 0 ? Num : null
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

export function ExtractMalIdsFromMyDubList(Data) {
    if (!Data || typeof Data !== 'object' || !Array.isArray(Data.dubbed)) return []
    return Data.dubbed.map(ToPositiveInt).filter(Id => Id !== null)
}

export function ExtractMalIdsFromMalDubInfo(Data) {
    if (!Data || typeof Data !== 'object') return []
    const Ids = []
    if (Array.isArray(Data.dubbed)) Ids.push(...Data.dubbed)
    if (Array.isArray(Data.incomplete)) Ids.push(...Data.incomplete)
    return Ids.map(ToPositiveInt).filter(Id => Id !== null)
}

export function ExtractMalIdsFromMalibria(Data) {
    if (!Array.isArray(Data)) return []
    return Data.map(Item => ToPositiveInt(Item?.myanimelist_id)).filter(Id => Id !== null)
}

export function ExtractMalIdsFromMalToAnilibria(Data) {
    if (!Array.isArray(Data)) return []
    return Data.map(Item => ToPositiveInt(Item?.idMal)).filter(Id => Id !== null)
}

export function BuildTracksSummary(LanguageResults) {
    const Tracks = {}

    for (const { Lang, Entries } of LanguageResults) {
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

export async function RunDubsWorker() {
    Fs.mkdirSync(DataDir, { recursive: true })

    console.log('Downloading SIMPLYAKIB/AnimeMappings and dub sources...')

    const [
        MappingsData,
        MalDubsData,
        MalLatinoData,
        MalGerDubsData,
        MalibriaData,
        MalToAnilibriaData,
        ...MyDubListData
    ] = await Promise.all([
        FetchJson('SIMPLYAKIB/AnimeMappings', Sources.Mappings, { Required: true }),
        FetchJson('MAL-Dubs (English)', Sources.MalDubs),
        FetchJson('MAL-Doblajes-Latinos (Spanish)', Sources.MalLatinoDubs),
        FetchJson('MAL-GerDubs (German)', Sources.MalGerDubs),
        FetchJson('MALibria (Russian)', Sources.Malibria),
        FetchJson('MALToAnything AniLibria (Russian)', Sources.MalToAnilibria),
        ...Languages.map(Lang => FetchJson(`MyDubList (${Lang.Name})`, Sources.MyDubList(Lang.Key)))
    ])

    const Lookup = BuildMappingsLookup(MappingsData)
    console.log(`Loaded mappings lookup (${Lookup.ByMal.size} MAL IDs, ${Lookup.ByAniList.size} AniList IDs).`)

    // Collect MAL IDs per language from all conflict-free sources
    const ExtraMalIdsByLang = {
        English: ExtractMalIdsFromMalDubInfo(MalDubsData),
        Spanish: ExtractMalIdsFromMalDubInfo(MalLatinoData),
        German: ExtractMalIdsFromMalDubInfo(MalGerDubsData),
        Russian: [
            ...ExtractMalIdsFromMalibria(MalibriaData),
            ...ExtractMalIdsFromMalToAnilibria(MalToAnilibriaData)
        ]
    }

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
        const FilePath = Path.join(DataDir, `${Lang.Key}.json`)
        const PreviousEntries = ReadExistingLanguageEntries(FilePath)
        const FileMissing = !Fs.existsSync(FilePath)

        if (MyDubListData[I] === null && !FileMissing) {
            console.warn(`Warning: Skipping ${Lang.Key}.json update because MyDubList failed to download.`)
            LanguageResults.push({ Lang, Entries: PreviousEntries })
            continue
        }

        const RawMalIds = [
            ...ExtractMalIdsFromMyDubList(MyDubListData[I]),
            ...(ExtraMalIdsByLang[Lang.Name] || [])
        ]

        const MappedEntries = RawMalIds
            .map(MalId => MapToEntry({ MalId }, Lookup))
            .filter(Boolean)

        // Final end-of-process ID sync against the latest SIMPLYAKIB/AnimeMappings
        // so any AniListId or MyAnimeListId updates apply without creating duplicates.
        const SyncedEntries = SyncEntriesWithMappings(MappedEntries, Lookup, PreviousEntries)
        const FreshEntries = DedupeAndSort(SyncedEntries)
        const Diff = DiffEntries(FreshEntries, PreviousEntries)

        if (Diff.Changed || FileMissing) {
            const Output = [...Diff.Entries, { LastUpdated: Timestamp }]
            const Content = JSON.stringify(Output, null, 2)
            PendingWrites.push({ Lang, FilePath, Content, Diff })
            UpdatedFiles.push(`${Lang.Key}.json`)
            TotalAdded += Diff.Added
            TotalUpdated += Diff.Updated
            TotalRemoved += Diff.Removed
        }

        LanguageResults.push({ Lang, Entries: Diff.Entries })
    }

    const Tracks = BuildTracksSummary(LanguageResults)
    const TracksContent = JSON.stringify(Tracks, null, 2)
    const PreviousTracks = ReadExistingTracks(TracksPath)
    const TracksChanged = !Fs.existsSync(TracksPath) ||
        TracksContent !== JSON.stringify(PreviousTracks, null, 2)

    // Final write step: overwrite each changed file once at the very end.
    for (const Item of PendingWrites) {
        Fs.writeFileSync(Item.FilePath, Item.Content)
        console.log(`Updated data/${Item.Lang.Key}.json (${Item.Diff.Entries.length} entries | +${Item.Diff.Added} ~${Item.Diff.Updated} -${Item.Diff.Removed})`)
    }

    if (TracksChanged) {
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
