# dnsbatch-cli

Batch DNS lookups for a file of domains. Reads one domain per line, resolves the
requested record types, and prints CSV you can open in a spreadsheet.

## Quick start

```
node --experimental-strip-types src/cli.ts domains.txt --types A,CNAME --out records.csv
```

From a clone:

```
git clone https://github.com/emnik2vanya/dnsbatch-cli
cd dnsbatch-cli
node --experimental-strip-types src/cli.ts domains.txt --types A,CNAME
```

## Flags

| flag | default | notes |
| --- | --- | --- |
| `--types` | `A,CNAME` | comma separated, one or more of A, AAAA, CNAME, MX, TXT |
| `--concurrency` | `8` | lookups in flight at the same time |
| `--timeout-ms` | `5000` | per-query timeout passed to the resolver |
| `--resolver` | system | comma separated name servers, e.g. `1.1.1.1,9.9.9.9` |
| `--out` | stdout | write the CSV to a file instead of the terminal |
| `--quiet` | off | skip the row summary on stderr |
| `-h`, `--help` | | print usage and exit 0 |

## Input

One domain per line. Blank lines are skipped, `#` starts a comment, duplicates
are collapsed after lowercasing and stripping the trailing dot.

```
# domains we care about
python.org
kernel.org
wikipedia.org
```

## Output

```
domain,type,value,ttl_seconds,status,detail
python.org,A,151.101.64.223,3600,ok,
python.org,CNAME,,,empty,ENODATA
wikipedia.org,A,198.35.26.96,600,ok,
```

`status` is `ok`, `empty` (no records, ENOTFOUND/ENODATA) or `error` (timeout,
SERVFAIL, bad reply). `ttl_seconds` stays blank for record types where node does
not expose a TTL.

## Exit codes

| code | meaning |
| --- | --- |
| 0 | every lookup finished cleanly |
| 1 | at least one lookup errored, rows are still written |
| 2 | bad flags, unreadable input file, or no valid domains |

## Tests

```
node --experimental-strip-types --test tests/
```

The tests run against a fake lookup table, so they do not touch the network.
