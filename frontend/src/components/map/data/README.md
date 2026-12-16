# District data

`pitea-districts.json` holds the four official districts in Piteå municipality as GeoJSON (WGS84, five
decimals). `../areas.ts` builds the map areas from it.

| `distriktskod` | `distriktsnamn` |
| --- | --- |
| 325001 | Hortlax |
| 325002 | Piteå stadsdistrikt |
| 325003 | Piteå landsdistrikt |
| 325004 | Norrfjärden |

- **Source:** Lantmäteriet, Geotorget, Distriktsindelning (GeoPackage, SWEREF 99 TM)
- **Downloaded:** 2026-12-14
- **Licence:** CC0

## How it was made

Run once by hand with mapshaper 0.8.23, outside the repository. It is not part of the build, and neither
mapshaper nor the GeoPackage belongs in the project.

```sh
npx mapshaper distrikt.gpkg \
    -filter 'distriktskod >= 325001 && distriktskod <= 325004' \
    -proj wgs84 \
    -filter-fields distriktsnamn,distriktskod \
    -o pitea-districts.json format=geojson precision=0.00001
```

The boundaries are not simplified: in full detail the file is about 50 KB, and neighbouring districts share
exactly the same border points. If a newer version needs simplifying, use mapshaper's `-simplify` on all
districts together, so the shared borders stay identical.
