# Design

For operators who run a fleet of devices all day: find a device, see what it
sends, connect it, share it. Dense, calm, quick. The values are in
`src/theme.css`, and nowhere else: change them there or in Studio.

## Colours

| Variable                  | For                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `--look-primary`          | what people act on: the main button, links, focus, the chosen tab. The menu is a dark shade of it |
| `--look-accent`           | the dot in the mark; nothing else yet                                                             |
| `--look-background`       | the page behind the cards                                                                         |
| `--look-text`             | text; softer text, lines and quiet badges are shades of it                                        |
| `--good` `--warn` `--bad` | states only, always with a word beside the colour                                                 |
| `--line-1` … `--line-8`   | lines of a chart, in this order. A device keeps its colour when others are hidden                 |

`--act`, `--surface`, `--ink`, `--line`, `--hover` and `--chosen` are what the
screens use. They follow from the main values with `color-mix()`, and have
their own values for dark colours, which a person turns on in the menu under
their name, or in their system.

## Type and space

- `--look-heading` for headings, `--look-body` for the rest, `--mono` for
  serials, topics and what is copied into a terminal.
- Sizes: `--text-s` for headings of columns, badges and hints, `--text-m` for
  everything, `--text-l` for the title of a card, `--text-xl` for the page.
- Numbers in columns are `.num`, so that digits stand below each other.
- Space comes in quarters of a rem: 0.5 between controls, 1 between cards.
- Corners are `--look-radius`; cards are a little rounder, badges are pills.

## Parts

All are in `src/ui`.

- **Screen**: the title, what it belongs to above it, actions at the right.
  At most one is the main one (`look="main"`), for the usual next step.
  Deleting is in the menu with the dots, and asks first.
- **RecordList**: a table with the search box and filters above it. The name
  leads to the record. More rows load while scrolling. Columns marked `extra`
  are left out on a phone.
- **A record's page**: at the left what people came for, such as its messages,
  and what it is connected to; its details in a narrow column at the right.
- **RecordForm**: one column, labels above, "(optional)" where a field may
  stay empty, hints below. What is wrong is said at the field, once sending
  was tried.
- **Part**: the records that belong to the one on the page, added to and taken
  from in place.
- **Badge**: a state has a dot and a colour. Tags and kinds have neither.
- **Empty**: says what would be here, and how to get it there if the person
  can. Inside a card it is one sentence.
- **Chart**: one measurement for each chart, a line for each device, at most
  eight. Never two scales. The same data is always there as a table.

## Do

- Say it as people do: "Sends to", "Heard by", "Can view", "2 hours ago".
- Show that somebody may not do something by leaving it out, not by a button
  that fails.
- Keep what was typed when something goes wrong.

## Don't

- Don't show an id, except to copy it into a device.
- Don't give a screen a colour or a size of its own.
- Don't put a word where a table already says it.
