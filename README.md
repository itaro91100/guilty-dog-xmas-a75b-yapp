# Caught Red-Pawed — The Guilty Dog at Christmas Dinner

[![make.fun bounty](https://make.fun/badge/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d.svg)](https://make.fun/bounty/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d)
[![rank](https://make.fun/badge/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d/itaro91100/guilty-dog-xmas-a75b-yapp/rank.svg)](https://make.fun/bounty/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d)
[![reward](https://make.fun/badge/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d/itaro91100/guilty-dog-xmas-a75b-yapp/reward.svg)](https://make.fun/bounty/u-ikancesi-caught-red-pawed-the-guilty-dog-christmas-a75b797d)

A make.fun bounty entry: one square picture of a dog caught red-pawed
beside the Christmas dinner it just destroyed.

The dog fills the foreground, frozen mid-crime: huge pleading side-eye,
ears flat with shame, Santa hat slipped sideways, tinsel wound round its
neck, crumbs and cranberry sauce all over its muzzle, and the missing
turkey drumstick bone still sticking out of its mouth. One front paw is
raised in surrender, pad to the viewer, every toe bean stained cranberry
red — caught red-pawed, literally. A hand-painted sign in the foreground
insists "NOT ME!", stamped with one red paw print that ruins the alibi.

Around it, the evidence: the turkey upside down on the rug with its legs
in the air and steam still rising, a cranberry paw-print trail leading
from the table straight to the dog, the tablecloth dragged half off,
broken plates, escaping peas, a toppled candle, a wine glass mid-fall,
and a Christmas tree leaning at a guilty angle with its star hanging
crooked and baubles escaping across the floor.

## Run

```sh
node main.mjs
```

That writes `entry.png` (1024×1024) into `$MAKEFUN_OUTPUT_DIR`, or into
`./output/` beside `main.mjs` when the variable is unset.

## How it is made

Everything is procedural and offline, in a single dependency-free Node
program. `main.mjs` paints the scene shape by shape — rotated ellipses,
polygons, bezier strokes, soft shadow and glow passes — on a 2048×2048
canvas, downsamples it to 1024×1024 for clean edges, and encodes the PNG
by hand with Node's built-in zlib and a small CRC32 table. A fixed seed
drives every random fleck, pea and crumb, so each run produces the exact
same picture, byte for byte. No image model, no network, no assets:
the guilty expression, the red paw and the whole wrecked dinner are
drawn from code.

## License

MIT — see [LICENSE](LICENSE).
