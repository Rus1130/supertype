# supertype
SuperType is an easy way to add a typewriter effect to your webpage. Just type your text in a `.st` file, and it will be rendered on your webpage with a typewriter effect. You can also add tags to change the speed, color, and other properties of the typewriter. I recommend using this [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) extension for VSCode to be able to see it effectively.
## Why?
I created this because I have a personal problem where I tend to skip ahead in texts and spoil myself to later parts. I wanted a way to create texts without the ability to skip ahead. Later inspirations were the text effects of Undertale and Deltarune.
## Examples
Look at `example.st` for an example of how to use supertype. Look at `index.html` for an example of how to use supertype in a webpage.

## Things to Know
- Block tag: `[tagName] ... [tagname end]`
- `[tagName \]`: Documentation shorthand for block tags.
- Root (context): the main content of the `.st` file; all text and tags outside of pages and mixins.
- `[@tag]`: at tag
- `[$tag]`: force(d) tag
- `[!tag]`: bang tag
- Raw newlines and whitespace at the beginning of lines are ignored in .st files. use `[newline]`, `[linebreak]` to create (a) newline(s), and `[tab count<Number>]` to create whitespace at the beginning of a line.
- If you want to style the typewriter, just style it yourself through `tw.target` or `tw.targetParent`.

## Types
```
  Number : 1
         | 1000
         | 3.5

  String : "hello"
         | "multiple words"

 Boolean : true
         | false

   Color : #ff0000
         | 255,0,0


Specific : group
         | instant
         | end
           etc...
         | I/O
           This specific type means that the tag accepts both the on and off specific.
           If no specific is present, it will default to on.    
```

## None
`none` is a specific that is a universal stand-in for "no argument was passed". For example, if you use the tag `[speed none]`, the typewriter will understand it as:
```js
{
    type: "tag",
    name: "speed",
    args: [undefined]
}
```

And so, it will error, as no first argument was passed.

## Header
`|` is used to show value defaults. For example, `Number | 1000` means that if you do not include a value for that specific `Number`, it will default to `1000`. If there is no `|`, that line is required.
```
typewriter: {
    charDelay: Number
    newlineDelay: Number
    textColor: Color
    backgroundColor: Color
    instant: Boolean | false
    completionBar: Boolean | false
    wordWrap: Number | Infinity
    previewMode: Boolean | false
    backToTop: Boolean | false
    markdownStyling: Boolean | true
    customDelays: {
        String: Number
    }
}
```
```
charDelay - The delay between each character being typed, in milliseconds.
newlineDelay - The delay between each newline being typed, in milliseconds.
textColor - The color of the text. Can be a hex code or an rgb value.
backgroundColor - The color of the background. Can be a hex code or an rgb value.
instant - If true, all text will be typed instantly. Defaults to false.
completionBar - If true, a completion bar will be shown at the bottom of the typewriter. Defaults to false. Not implemented.
wordWrap - The number of characters before the typewriter will wrap to the next line. Defaults to Infinity.
previewMode - Muh
backToTop - If true, the typewriter will scroll to the top of the page when it is finished. Defaults to false.
customDelays - An object that maps characters to their custom delays. For example, if you want the comma to have a delay of 500ms, you would set `customDelays: { ",": 500 }`.
markdownStyling - If true, markdown styling can be used in the text. Defaults to true.
```

## Tags
`label<Type>` is used to show the type of the value that is expected for that specific label. For example, `speed delay<Number>` means that the `delay` value must be a `Number`. If something is followed by `?`, it means that the value is optional.
Specifics may occur anywhere in the tag, as long as they are after the non-specific arguments.

### Text
Displays text in various ways.
| Tag                                          | Description                                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `[newline]`                                  | Creates a newline. Rendered instantly, but delay is attached to the next displayable character.                 |
| `[newline instant]`                          | Creates a newline with no delay.                                                                                |
| `[newline eager]`                            | Creates a newline immediately followed by a delay.                                                              |
| `[linebreak]`                                | Creates two newlines. Rendered instantly, but delay is attached to the next displayable character.              |
| `[linebreak instant]`                        | Creates two newlines with no delay.                                                                             |
| `[linebreak eager]`                          | Creates two newlines immediately followed by a delay.                                                           |
| `[tab count<Number>]`                        | Inserts `count` spaces.                                                                                         |
| `[tab count<Number> fill]`                   | Inserts `count` spaces. The spaces will be the background color.                                                |
| `[removelast count<Number>]`                 | Removes the last `count` rendered characters from the typewriter.                                               |
| `[removelast count<Number> instant]`         | Removes the last `count` rendered characters from the typewriter instantly.                                     |
| `[repeat str<String> count<Number>]`         | Repeats `str` `count` times.                                                                                    |
| `[repeat str<String> count<Number> instant]` | Instantly repeats `str` `count` times.                                                                          |
| `[repeat count<Number> \]`                   | Repeats the content `count` times.                                                                              |
| `[repeat count<Number> instant \]`           | Instantly repeats the content `count` times.                                                                    |
| `[mixin name<String> \]`                     | Creates a mixin with the name `name`. See the Mixins section for more information.                              |
| `[@use name<String> ...]`                    | Uses the mixin with the name `name`, and passes in the parameters. See the Mixins section for more information. |
| `[@use name<String> ... \]`                  | See the Mixins section for more information.                                                                    |

#### Text - Compatibility
| Tag                  | Description           |
| -------------------- | --------------------- |
| `[newline sticky]`   | Same as `[newline]`   |
| `[linebreak sticky]` | Same as `[linebreak]` |

### Timing
Modifies character timing.
| Tag                                        | Description                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `[sleep ms<Number>]`                       | Pauses the typewriter for `ms` milliseconds.                                              |
| `[speed delay<Number>]`                    | Sets `charDelay` to `delay` milliseconds.                                                 |
| `[speed delay<Number> override]`           | Sets `charDelay` to `delay` milliseconds and ignores all `customDelays`.                  |
| `[speeddefault]`                           | Resets `charDelay` to the default value and disables override mode.                       |
| `[custom character<String> delay<Number>]` | Sets `customDelays[character]` to `delay` milliseconds. Use "\n" to change newline delay. |
| `[customremove character<String>]`         | Removes `customDelays[character]`.                                                        |
| `[instant I/O]`                            | Controls instant mode. All delays are set to 0.                                           |
| `[$instant I/O]`                           | Controls force instant mode. Same as pressing the instant keybind.                        |
| `[ignore I/O]`                             | Controls ignore mode. All custom character delays will be ignored.                        |

### Styling
Change the color of the text and background.
| Tag                       | Description                                           |
| ------------------------- | ----------------------------------------------------- |
| `[color color<Color>]`    | Sets the text color to `color`.                       |
| `[color reset]`           | Resets the text color to the default.                 |
| `[bg color<Color>]`       | Sets the background color to `color`.                 |
| `[bg reset]`              | Resets the background color to the default.           |
| `[textsize size<Number>]` | Sets the text size to `size`.                         |
| `[textsize default]`      | Resets the text size to the CSS default.              |
| `[resetcolors]`           | Resets the text and background colors to the default. |
| `[raw \]`                 | Renders the content as raw characters.                |
| `[swap]`                  | Swaps the text and background colors.                 |
| `[bold I/O]`              | Renders the content in bold.                          |
| `[italic I/O]`            | Renders the content in italics.                       |
| `[strike I/O]`            | Renders the content in strike.                        |
| `[underline I/O]`         | Renders the content in underline.                     |


### Pages
| Tag                                       | Description                                                                                                          |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `[page name<String> \]`                   | Creates a page with the name `name`. The content inside the tags will be rendered when the page is opened.           |
| `[gopage page<String> text<String>]`      | Creates a button that opens page `page`, with text `text` on the button.                                             |
| `[gopage page<String> text<String> keep]` | Creates a button that opens page `page`, with text `text` on the button. It will not remove currently rendered text. |
| `[$page page<String>]`                    | Forces the typewriter to open the page with name `page`.                                                             |
| `[$page page<String> keep]`               | Forces the typewriter to open the page with name `page`. It will not remove currently rendered text.                 |

### Fun Effects
FUN!
| Tag                                                             | Description                                                                             |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `[glitch count<Number>]`                                        | Inserts `count` glitching characters.                                                   |
| `[glitch count<Number> group]`                                  | Inserts `count` glitching characters all at once.                                       |
| `[jitter text<String> strength<Number>]`                        | Inserts `text` with a jittering effect of `strength`.                                   |
| `[jitter text<String> strength<Number> group]`                  | Inserts `text` with a jittering effect of `strength` all at once.                       |
| `[jitter text<String> strength<Number> shared]`                 | Inserts `text` with a shared jittering effect of `strength`.                            |
| `[accuracy value<Number>]`                                      | Sets the accuracy of the typewriter. Value is 0 to 1.                                   |
| `[unscramble text<String> ms<Number>]`                          | Unscrambles `text` over `ms` milliseconds.                                              |
| `[unscramble text<String> minimumMs<Number> maximumMs<Number>]` | Unscrambles `text` over a random time between `minimumMs` and `maximumMs` milliseconds. |
| `[gradient text<String> gradient<String>]`                      | Creates a gradient effect on `text` using the CSS gradient `gradient`.                  |

### Miscellaneous
Other tags.
| Tag                           | Description                                                                                                           |
| ---------------------------   | --------------------------------------------------------------------------------------------------------------------- |
| `[function name<String> ...]` | Calls the JavaScript function with the specified name. JS functions are defined in the `SuperType` class constructor. |
| `[@import \]`                 | See `imports` section.                                                                                                |
| `[$start]`                    | Forces the typewriter to start from where the tag is. If inside of a page, the page will start wherever the tag is.   |
| `[$separate I/O]`             | Controls force separate mode. Forces the renderer to have each character be it's own element.                         |
| `[!noop]`                     | Does nothing.                                                                                                         |
| `[$scroll]`                   | Forces the typewriter to scroll. There should be zero reason to use this tag, as the typewriter will always scroll automatically. If, for whatever reason, you need to use this tag to make the typewriter scroll, please contact me. |

### Mixins
Mixins are a way to create reusable blocks of tags and text.

#### Create a mixin
```
[mixin "name"]
    hello![newline]
[mixin end]
```

Using the mixin above would look like this:

```
[@use "name"]
[@use "name"]
```

And would render as:

```
hello!
hello!
```

#### Mixin Placeholders
Include `<String>`, `<Number>`, `<Boolean>`, or `<Color>` in the mix-in as placeholders. The order they appear in the mixin dictates the order they must be passed in when using the mixin.

```
{{# definition #}}
[mixin "name"]
    hello <String>![newline]
[mixin end]

{{# usage #}}
[@use "name" "johny"]
[@use "name" "clara"]

{{# output #}}
hello johny!
hello clara!
```
#### Mixin content
You can use the special `<Content>` placeholder inside of a mixin to allow for the `@use` tag to be wrapped. This can be combined with regular mixin placeholders
```
{{# definition #}}
[mixin "content mixin"]
    *[color #ff0000]<Content>!* WOW![color reset][newline]
    wow hi. <String>
[mixin end]

{{# usage #}}
    You can add /cool things/[newline]fun
[@use end]

{{# result #}}
*[color #ff0000]You can add /cool things/[newline]fun!* WOW![color reset][newline]
wow hi. My name is bill
```

Index specification: `<Number:1>`
default values: `<String|"Hello!">`

### Imports
Imports are a way to include other `.st` files into your current file.

`importExample.st`:
```
typewriter: {
    charDelay: 40
    newlineDelay: 120
    textColor: #ffffff
    backgroundColor: #000000
    customDelays: {
        ",": 500
    }
}
imported root page.

[page "page"]
    this is an imported page. WOW! [newline]
[page end]

[mixin "imported-mixin"]
    this is an imported mixin, <String>![newline]
[mixin end]
```
To import the files, used a block import tag in your main `.st` file. Inside of the tag, include the path to the file you want to import. If you want to import multiple files, separate the paths by newlines.
```
[@import]
    importExample.st
[@import end]
```

Once imported, the pages and mixins can be used. Page names are prefixed with the file name, so `page` becomes `fileName-page`, including the root context. Mixins are not prefixed. Headers are ignored.

## Comments
```
{{#
hi
#}}

{{# whoa #}}
```

## Markdown
Markdown persists through newlines, but due to limitations of the vscode extension, it will not show as so in `.st` files.
```
*bold*
/italic/
-strike-
_underline_
\-escape\-
```
