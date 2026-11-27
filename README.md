# Rupa

A JSON toolkit that tells you exactly where your JSON is broken, then formats, explores, queries, diffs and converts it.

## The name

*Rupa* (रूप) is Sanskrit for form, shape or appearance. JSON is all shape: the same data, given whatever form you need next.

## Features

- **Validate** with a hand-written parser that reports the precise line and column, a readable message and a caret under the problem. It catches trailing commas, single quotes, unquoted keys, leading zeros, raw line breaks in strings, comments, `NaN`/`undefined`, and unclosed objects (naming the line they opened on). It also warns about duplicate keys and integers too large to survive `JSON.parse`.
- **Format** pretty (2 spaces, 4 spaces or tabs) or minified, optionally with sorted keys, syntax highlighted. Copy, download, or write it back into the editor.
- **Tree** view with collapsible nodes (children render lazily, so large files stay quick). Selecting a line shows its path; double-click or Enter sends it to the query tab.
- **Query** with a JSONPath subset: `$`, `.key`, `['key']`, `..key`, `*`, `[n]`, `[-1]`, `[0,2]`, `[1:3]` and filters like `[?(@.price < 10 && @.isbn)]` or `[?(@.name =~ /^a/i)]`. Each result shows its full path.
- **Diff** two documents structurally. Objects are compared by key, arrays are aligned with a longest-common-subsequence pass so an inserted item shows up as one insertion rather than a cascade of changes. Unchanged subtrees fold to a one-line summary.
- **TypeScript** interfaces inferred from the data: arrays of objects merge into one interface, keys missing from some items become optional, mixed values become unions, identical shapes are reused.
- **CSV** from arrays: nested objects flatten to dotted columns, arrays stay as JSON, quoting follows RFC 4180. If the root isn't an array, the first array of objects inside it is used.
- Open a file or drop one on the editor. Your input is kept in `localStorage` between visits (guarded, so it still works when storage is blocked).
- Light and dark themes, keyboard accessible tabs, responsive to 375px.

## Run locally

Open `index.html` directly in a browser, or serve the folder:

```sh
python -m http.server 8000
# visit http://localhost:8000
```

There is no build step. The site is GitHub Pages ready.

## Usage

Paste this:

```json
{
  "a": 1,
  "b": [1, 2,]
}
```

and the status card reads:

```
Line 3, column 13
Trailing comma is not allowed before ']'
2 |   "a": 1,
3 |   "b": [1, 2,]
  |             ^
```

With the built-in bookstore sample, the query `$.store.book[?(@.price < 10)].title` returns:

```
$.store.book[0].title  "Sayings of the Century"
$.store.book[2].title  "Moby Dick"
```

Diffing the sample against its edited copy gives `2 added, 1 removed, 2 changed` (excerpt):

```
    "book": [
      { 4 keys }
      {
        "category": "fiction"
        "author": "Evelyn Waugh"
        "title": "Sword of Honour"
-       "price": 12.99
+       "price": 10.99
      }
      { 5 keys }
+     {
+       "category": "fiction"
+       "author": "Ursula K. Le Guin"
+       "title": "The Dispossessed"
+       "price": 9.5
+     }
      { 5 keys }
    ]
```

TypeScript output for `{"id": 1, "owner": {"login": "u"}, "items": [{"sku": "a", "qty": 1}, {"sku": "b", "note": "n"}]}`:

```ts
export interface Root {
  id: number;
  owner: Owner;
  items: Item[];
}

export interface Item {
  sku: string;
  qty?: number;
  note?: string;
}

export interface Owner {
  login: string;
}
```

The core lives in `jsonkit.js` and also runs under Node:

```sh
$ node -e "const F=require('./jsonkit.js'); try { F.parse('{\"a\": 01}') } catch (e) { console.log(e.line + ':' + e.col, e.message) }"
1:7 Numbers cannot have leading zeros
```

## License

MIT, see [LICENSE](LICENSE).
