# Full city map and public food places

The map opens to the whole Chicago area, including the southern city beyond the
rail terminus. It can pan beyond the CTA envelope and zoom to restaurant streets.
`#map` opens directly to the citywide map. The Atlas normally opens in downtown
Explore. The Citywide map button carries a focused landmark into the larger
map, and its back arrow returns downtown.

MapLibre loads the OpenFreeMap vector style after map entry. Routes, stations,
and points use the same geographic projection as the vector base map. Chicago
and Loop presets frame the corresponding area, and 3D provides rotation and
tilt. Reset restores the Chicago extent and north orientation. The flat City of
Chicago reference map and CTA network remain available on vector or WebGL
failure. The browser suite uses local fixtures and checks the fallback
separately. Actual street detail is reviewed through a native browser during
normal viewing.

`content/public-places.json` is the sole source for food records in Dispatch,
Atlas and the rollback renderer. The food layer does not modify the empty
personal Beli history or private Chicago Masterlist.

- [Beli × Resy top-rated Chicago](https://blog.resy.com/2026/10/beli-restaurants-chicago/): the first five entries in the public list of Resy restaurants, published October 30, 2026. This is not a Beli weekly ranking or a ranking of every Chicago restaurant.
- [OpenTable Chicago weekly most-booked](https://www.opentable.com/metro/chicago-restaurants?lang=en-us): the five entries displayed in its weekly most-booked section when checked October 30, 2026. It is a dated snapshot; there is no claim of a live popularity feed or automatic refresh.

Each place carries its restaurant information link and source collection. Street
addresses were checked against restaurant or booking pages and geocoded with the
public US Census Geocoder. Coordinates are approximate street-address positions,
not entrances. The exact geocoder request is preserved per record. Bavette’s
includes its official temporary-closure notice, checked with the snapshot.
Rankings, notices and addresses must be rechecked before changing the checked
date. Do not relabel an old snapshot as current without revisiting its source.

Nearby food places cluster into numbered markers as the map zooms out. Selecting
a cluster zooms closer; the food button and search provide access to every record
without relying on small map marks. The two collections have independent layer
toggles and separate source labels. Restaurant details show rank, address, date,
source and available notices. Personal ratings are never implied.
