# AnimeDubs

An automated anime dub availability JSON dataset maintained by **SIMPLYAKIB**, saved to `data/<language>.json` and `data/tracks.json`.

## Sources

1. [SIMPLYAKIB/AnimeMappings](https://github.com/SIMPLYAKIB/AnimeMappings)
2. [Joelis57/MyDubList](https://github.com/Joelis57/MyDubList)
3. [MAL-Dubs/MAL-Dubs](https://github.com/MAL-Dubs/MAL-Dubs)
4. [Leviatarius/MAL-Doblajes-Latinos](https://github.com/Leviatarius/MAL-Doblajes-Latinos)
5. [Funami580/MAL-GerDubs](https://github.com/Funami580/MAL-GerDubs)
6. [qt-kaneko/MALibria](https://github.com/qt-kaneko/MALibria)
7. [notwindstone/MALToAnything](https://github.com/notwindstone/MALToAnything)

## What It Gives You

- `AniListId`, `MyAnimeListId`

## How to Use

```js
const Res = await fetch('https://raw.githubusercontent.com/SIMPLYAKIB/AnimeDubs/main/data/english.json')
const Dubs = await Res.json()
const Entries = Dubs.filter(Item => !('LastUpdated' in Item))
const Show = Entries.find(Item => Item.AniListId === 1)
console.log(Show)
```

## Examples

### 1. English

```json
{
  "AniListId": 1,
  "MyAnimeListId": 1
}
```

### 2. Hindi

```json
{
  "AniListId": 20,
  "MyAnimeListId": 20
}
```

### 3. Russian

```json
{
  "AniListId": 101922,
  "MyAnimeListId": 38000
}
```

## How to Make Your Own

1. Fork `SIMPLYAKIB/AnimeDubs` to your GitHub account (keep `LICENSE` and credit **SIMPLYAKIB**).
2. Create a fine-grained GitHub token with **Actions: Read and write** on your fork.
3. Set up a `POST` cron job (for example on [cron-job.org](https://cron-job.org)) every 15 minutes:

```text
https://api.github.com/repos/YOUR_USERNAME/YOUR_REPO/actions/workflows/update-dubs.yaml/dispatches
```

**Headers:**

| Key | Value |
| --- | --- |
| `Accept` | `application/vnd.github+json` |
| `Authorization` | `Bearer YOUR_GITHUB_TOKEN` |
| `Content-Type` | `application/json` |
| `X-GitHub-Api-Version` | `2022-11-28` |
| `User-Agent` | `cron-job-org` |

**Body:**

```json
{"ref":"main"}
```

4. Or run it locally:

```bash
pnpm install
node update-dubs.js
```
