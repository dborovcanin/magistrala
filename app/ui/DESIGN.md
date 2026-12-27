# Design

For operators who run a fleet of devices all day: find a device, see what it
sends, connect it, share it. It looks as Magistrala always did: a navy menu, a
white page, pale blue behind dashboards. The values are in `src/theme.css`, and
nowhere else: change them there or in Studio.

## Colours

| Variable                  | For                                                                                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--look-primary`          | the menu, the card for signing in, and what people act on: main buttons, links, focus                                                                                                   |
| `--look-accent`           | what is well: the shield of something enabled, and what says that something was done                                                                                                    |
| `--look-background`       | the page                                                                                                                                                                                |
| `--look-text`             | text; softer text and lines are shades of it                                                                                                                                            |
| `--pale`                  | behind the charts of a dashboard, and below the pointer                                                                                                                                 |
| `--on` `--off`            | the shield of a state, always with a word beside it                                                                                                                                     |
| `--good` `--warn` `--bad` | words and notes: done, take care, went wrong                                                                                                                                            |
| `--line-1` … `--line-8`   | lines of a chart, in this order. A device keeps its colour when others are hidden. They can be told apart by the colour-blind, which the old ones could not: check before changing them |

`--act`, `--link`, `--surface`, `--ink`, `--line`, `--hover` and `--chosen` are
what the screens use. They follow from the main values with `color-mix()`, and
have their own values for dark colours, which a person turns on in the menu
under their name, or in their system.

## Type and space

- `--look-heading` for headings, `--look-body` for the rest, `--mono` for
  serials, topics and what is copied into a terminal.
- Sizes: `--text-s` for badges and hints, `--text-m` for everything, `--text-l`
  for the title of a card, `--text-xl` for the page.
- Numbers in columns are `.num`, so that digits stand below each other.
- Space comes in quarters of a rem: 0.5 between controls, 1 between cards.
- Corners are `--look-radius`; cards are `--round`, a little rounder.

## Motion

Short, and only where something answers a hand or comes into sight. `--quick`
is for what is pressed or pointed at, and for small lists; `--calm` for a
screen, a dialog, a note. Both end softly, with `--ease`.

- A new screen, a dialog or a note comes up by a few pixels as it appears. A
  list that opens comes down from its button. A toast goes as softly as it came.
- A button gives way a little when it is pressed. Bars, gauges and pies move to
  their new value.
- What is still loading is only shown after a tenth of a second, so that a quick
  answer doesn't blink.
- Rows, and charts over time, do not move when new data comes: people read them.
- Move only `opacity`, `translate`, `rotate`, `scale` and colours. Anything else
  makes the browser arrange the whole page again.
- Whoever asked their system for less motion gets none: take the times from
  the variables, which are zero then. What repeats without end is turned off
  at the end of `theme.css`.

## Parts

All are in `src/ui`, but for the menu and the bar, in `src/shell.tsx`.

- **Menu**: the workspace on top, then places in groups. The button in the bar
  makes it thin, which is remembered. On a phone it slides over the page.
- **Bar**: where one is, by name and never by id, and who is signed in.
- **Screen**: the title and actions at the right. At most one is the main one
  (`look="main"`), for the usual next step. Deleting is in the menu with the
  dots, and asks first.
- **Home**: how many there are of each kind, and how many of them are enabled.
  Each number leads to the list of just those. Below, the dashboards changed
  last. Only what the person may see is counted.
- **RecordList**: a table with the search box and filters above it. The name
  leads to the record. More rows load while scrolling. Columns marked `extra`
  are left out on a phone. With `card` it is shown as cards, or as the table.
  Rows can be chosen, and a bar over them then says what can be done to all of
  them. Each person chooses the columns and their order for themselves.
- **Import**: a CSV file with the names of the fields in its first line. What is
  wrong with a line is said before anything is made, and the lines that were
  left out can be saved, corrected and imported again.
- **A record's page**: at the left what people came for, such as its messages,
  and what it is connected to; its details in a narrow column at the right.
- **RecordForm**: one column, labels above, "(optional)" where a field may
  stay empty, hints below. What is wrong is said at the field, once sending
  was tried.
- **Dialog**: for one short thing that doesn't need a page. The first field has
  the focus. It stays open, with what was typed, when something goes wrong.
- **Messages**: a chart, a table, or JSON with the fields one chooses. A way to
  look, with its filters, can be given a name, and is then there for everybody.
- **Part**: the records that belong to the one on the page, added to and taken
  from in place.
- **State**: a shield in colour and a soft word. **Badge**: tags and kinds, a
  word with a thin border; filled for the tags of the dashboard one looks at.
- **Empty**: says what would be here, and how to get it there if the person
  can. Inside a card it is one sentence.
- **Chart**: one measurement for each chart, a line for each device, at most
  eight. Never two scales. Filled down to the line of zero it is an area chart.
  The same data is always there as a table.
- **Map**: points, darker for more, with what they say beside them where there
  is room. The pictures below them are OpenStreetMap's. A place is chosen by
  pressing on it, and an area by pressing on its corners; both can be typed.
- **Switch**: shows what the device says, not what was asked of it. Until it
  answers, that is said, and so is it when no answer comes.
- **Canvas**: the charts of a dashboard on twelve columns. In edit mode they are
  dragged, made larger at the corner, or moved with the arrow keys, and every
  change is kept at once. On fewer columns they follow in the same order.
- **Door**: signing in and what belongs to it, a navy card on the page.

## Do

- Say it as people do: "Sends to", "Heard by", "Can view", "2 hours ago".
- Show that somebody may not do something by leaving it out, not by a button
  that fails.
- Keep what was typed when something goes wrong.

## Don't

- Don't show an id, except to copy it into a device.
- Don't give a screen a colour or a size of its own.
- Don't put a word where a table already says it.
