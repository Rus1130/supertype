export class SuperTypeError extends Error {
    constructor(message) {
        super(message);
        this.name = "SuperTypeError";
    }
}

class TagRegistrar {
    static tags = new Map();

    /**
     * Register a class-based tag. The class must define a static `tagName`.
     * Any of `onTokenization`, `onUse`, `onRender` may be overridden; unimplemented
     * hooks fall back to the defaults defined on the base Tag class.
     *
     * @param {typeof Tag} TagClass
     */
    static registerTag(TagClass) {
        if (!TagClass.tagName) {
            throw new SuperTypeError(`Tag class "${TagClass.name}" must define a static tagName`);
        }

        if (TagRegistrar.tags.has(TagClass.tagName)) {
            throw new SuperTypeError(`Tag "${TagClass.tagName}" is already registered`);
        }

        TagRegistrar.tags.set(TagClass.tagName, TagClass);
    }
}

export class TagArgument {
    /**
     * Argument of type "none", used to pad the argument array up to a tag's
     * argAmount. Frozen so nothing can mutate the shared instance.
     */
    static NONE = Object.freeze(new TagArgument("none", undefined, "none"));

    constructor(type, value, raw = null) {
        this.type = type;
        this.value = value;
        this.raw = raw;
    }

    /**
     * type check, does not error
     * @returns {boolean}
     */
    is(...types) {
        return types.includes(this.type);
    }

    /**
     * value check, does not error
     * @param  {...any} values 
     * @returns {boolean}
     */
    equals(...values) {
        return values.includes(this.value);
    }

    /**
     * type check, throws error if not one of the types
     * @returns {void}
     */
    check(...types) {
        if (!types.includes(this.type)) {
            throw new SuperTypeError(
                `Invalid argument type: Expected one of ${types.join(", ")}, got ${this.type}`
            );
        }
    }

    toString() {
        return String(this.value);
    }

    /**
     * Pads `args` with "none" arguments up to `size` entries. Never truncates.
     * @param {TagArgument[]} args
     * @param {number} size
     * @returns {TagArgument[]}
     */
    static pad(args, size) {
        if (args.length >= size) return args;
        return [...args, ...Array(size - args.length).fill(TagArgument.NONE)];
    }

    /**
     * Splits raw tag arguments into value arguments and specifics.
     * All specifics must come after all value arguments, or this throws.
     * `none` stays in `args` as undefined so that positions are preserved.
     * `args` is padded with "none" arguments up to `size` entries.
     * @param {string[]} rawArgs
     * @param {number} [size] the tag's argAmount
     * @returns {{args: (TagArgument | undefined)[], specifics: string[]}}
     */
    static parseAll(rawArgs, size = 0) {
        const args = [];
        const specifics = [];

        for (const raw of rawArgs) {
            if (SuperType.SPECIFIC_TYPES.includes(raw)) {
                specifics.push(raw);
                continue;
            }

            if (specifics.length > 0) {
                throw new SuperTypeError(
                    `Invalid argument order: ${raw} cannot come after the specific argument ${specifics[0]}`
                );
            }

            args.push(TagArgument.parse(raw));
        }

        return { args: TagArgument.pad(args, size), specifics };
    }

    /**
     * Parses a single value argument (not a specific).
     */
    static parse(value) {
        if (value === "none") {
            return undefined//new TagArgument(undefined, undefined, undefined);
        }

        if (value.startsWith('"') && value.endsWith('"')) {
            return new TagArgument("string", value.slice(1, -1), value);
        }

        if (/^-?\d+(\.\d+)?$/.test(value)) {
            return new TagArgument("number", Number(value), value);
        }

        if (value === "true") {
            return new TagArgument("boolean", true, value);
        }

        if (value === "false") {
            return new TagArgument("boolean", false, value);
        }

        if (/^#[0-9a-fA-F]{6}$/.test(value)) {
            return new TagArgument("color", new Color(value).toString(), value);
        }

        if (/^\d{1,3},\d{1,3},\d{1,3}$/.test(value)) {
            const [r, g, b] = value.split(",").map(Number);

            if (
                r >= 0 && r <= 255 &&
                g >= 0 && g <= 255 &&
                b >= 0 && b <= 255
            ) {
                return new TagArgument("color", new Color(r, g, b).toString(), value);
            }

            throw new SuperTypeError(`Invalid RGB color: ${value}`);
        }

        throw new SuperTypeError(`Invalid value: ${value}`);
    }
}

/**
 * Base class for all SuperType tags. Extend this and override any subset of
 * the hooks; unimplemented hooks fall back to these defaults.
 *
 * Register with SuperType.registerTag(YourTagClass).
 *
 * All hooks are static — tags don't hold per-instance state, they operate on
 * the `engine` (the SuperType instance) and `token` ({ type, name, args, specifics, style })
 * that are passed in.
 */
export class Tag {
    /**
     * @type {string} the `[name ...]` identifier this tag responds to 
    */
    static tagName = null;

    /**
     * @type {number} The max number of arguments this tag takes. The argument
     * array is padded with "none" arguments up to this amount.
     */
    static argAmount = 0;

    /**
     * Called while tokenize() encounters this tag, with the raw (unparsed)
     * string arguments between the brackets.
     *
     * Default behavior: return { args, specifics } and tokenize() will
     * automatically push the standard
     * { type: "tag", name, args, specifics } token for you.
     *
     * For full control, return `false` instead - tokenize() will then push
     * nothing on your behalf, and you're expected to have already done
     * whatever you needed via `ctx.queue` (the live token array being built).
     * This lets a tag:
     *   - push multiple tokens (e.g. expand a macro into several tags/characters)
     *   - push zero tokens (pure side effect, nothing rendered)
     *   - inspect or edit tokens already pushed (ctx.queue[ctx.queue.length - 1], splice, etc.)
     *
     * `ctx.engine` is also available for immediate side effects on the engine
     * itself, e.g. toggling tokenizer state that affects how subsequent
     * characters get scanned (see RawTag - this must happen here rather than
     * in onUse, since tokenize() runs once, eagerly, over the whole body
     * before any animation/process() calls happen).
     *
     * @param {string[]} rawArgs
     * @param {{engine: SuperType, queue: object[], body: string, index: number}} ctx
     * @returns {{args: TagArgument[], specifics: string[]} | false}
     */
    static onTokenization(rawArgs, ctx) {
        return TagArgument.parseAll(rawArgs, this.argAmount);
    }

    /**
     * Returns the tag's specific, or undefined if it has none. Throws if
     * there is more than one, or if it isn't one of the allowed values.
     *
     * @param {string[]} specifics
     * @param {...string} allowed
     * @returns {string | undefined}
     */
    static readSpecific(specifics, ...allowed) {
        if (specifics.length > 1) {
            throw new SuperTypeError(`Too many specific arguments: ${specifics.join(", ")}`);
        }

        const [specific] = specifics;

        if (specific !== undefined && !allowed.includes(specific)) {
            throw new SuperTypeError(
                `Invalid argument value: Expected one of ${allowed.join(", ")}, got ${specific}`
            );
        }

        return specific;
    }

    /**
     * Throws if more than `max` value arguments were passed (`none` is ignored).
     *
     * @param {TagArgument[]} args
     * @param {number} max
     */
    static checkMaxArgs(args, max) {
        const extra = args.slice(max).find(arg => arg !== undefined && !arg.is("none"));

        if (extra !== undefined) {
            throw new SuperTypeError(`Unexpected argument: ${extra.raw ?? extra.value}`);
        }
    }

    /**
     * Called from process() when the typewriter reaches this token during
     * animation. Do validation and state mutation here. Return `false` to
     * skip the onRender call that would otherwise follow (e.g. when a tag
     * expands itself into other tokens instead of doing anything itself).
     *
     * @param {SuperType} engine
     * @param {{type: "tag", name: string, args: TagArgument[], specifics: string[], style: object}} token
     * @returns {false | void}
     */
    static onUse(engine, token) {
        if(token.name === undefined) throw new SuperTypeError("Missing tag name");
        throw new SuperTypeError(`Tag ${token.name} has no onUse() implementation`);
    }

    /**
     * Called from process() right after onUse (unless onUse returned false).
     * Do any actual visual/DOM output here.
     *
     * @param {SuperType} engine
     * @param {{type: "tag", name: string, args: TagArgument[], specifics: string[], style: object}} token
     */
    static onRender(engine, token) {}

    // ---------------------------------------------------------------------
    // Three optional hooks let a tag class reach outside the normal
    // onTokenization/onUse/onRender flow. Each one opts in by being
    // *overridden* on the subclass - there's no separate flag to set. The
    // engine detects opt-in with `Object.hasOwn(TagClass, "<hookName>")`,
    // i.e. "did this specific subclass define its own version", not just
    // "does this method exist" - the base versions below exist purely so
    // the hooks show up in JSDoc/autocomplete, and are never called
    // themselves. If none are overridden, nothing extra happens (e.g.
    // `raw`, which handles its own wrapping entirely inside onTokenization
    // by toggling tokenizer state).
    // ---------------------------------------------------------------------

    /**
     * Implement this if the tag needs to do one-time setup work right
     * before tokenize() runs over the full body - e.g. resetting engine
     * state that a previous load() call may have left behind. Only called
     * for tag classes that override it themselves - the base
     * implementation here is never invoked.
     *
     * Called once per tag class (not once per occurrence in the body),
     * right before `tokenize()` is invoked.
     *
     * @param {{engine: SuperType, body: string}} ctx
     * @returns {void}
     */
    static beforeTokenization(ctx) {}

    /**
     * Implement this if the tag wraps a span of content between an opening
     * `[name ...]` and a matching `[name end]`, and needs to rewrite or
     * consume that raw text BEFORE tokenization happens (e.g. a mixin
     * definition, which is stored as a text template rather than tokenized
     * on the spot). Only called for tag classes that override it
     * themselves - the base implementation here is never invoked.
     *
     * Called once per matched `[name ...] ... [name end]` block, with the
     * raw (unparsed) opening-tag args and the raw text content in between.
     *
     * May be async - the engine awaits the return value before continuing
     * to scan for the next match, so it's safe to do things like fetching
     * and loading another file here (see `@import`).
     *
     * @param {string[]} rawArgs
     * @param {string} content
     * @param {{engine: SuperType}} ctx
     * @returns {string | Promise<string>} text to splice into the body in
     *   place of the whole block (return "" to remove it entirely, as
     *   mixins do)
     */
    static extractBlock(rawArgs, content, ctx) {}

    /**
     * Implement this if the tag needs to route already-tokenized content
     * into a separate page (e.g. `page`, which decides which page
     * subsequent tokens land in). Only called for tag classes that
     * override it themselves - the base implementation here is never
     * invoked.
     *
     * Called for every token of this tag encountered while sorting tokens
     * into pages. Should create/validate the target page as a side effect
     * if needed, and return the page name to switch into (return "root" to
     * switch back to the default page, e.g. on `[name end]`).
     *
     * @param {SuperType} engine
     * @param {{type: "tag", name: string, args: TagArgument[], specifics: string[]}} token
     * @param {number} index
     * @returns {string}
     */
    static routeToPage(engine, token, index) {}

    /**
     * Optional: a regex source string constraining what the raw argument
     * text of a *block-opening* use of this tag may look like. If the args
     * after `[name ...]` don't match this pattern, runExtractBlockHooks
     * won't treat that occurrence as a block opener at all - it's left
     * alone for normal tokenize()/onUse() handling instead.
     *
     * Only needed for tags whose name is reused for both an inline,
     * self-contained form AND a block form (see RepeatTag).
     *
     * @type {string | null}
     */
    static blockOpenArgsPattern = null;


    static register(){
        TagRegistrar.registerTag(this);
    }
}

class BangNoopTag extends Tag {
    static tagName = "!noop";

    static onUse(engine, token) { }
}
BangNoopTag.register()

class TextSizeTag extends Tag {
    static tagName = "textsize";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx) {
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const value = args[0];
        const specific = Tag.readSpecific(specifics, "default");

        // first if its a specific default
        if (specific === "default") {
            ctx.queue.push({ type: "style", value: "textSize", args: [new TagArgument("string", ctx.engine.header.textSize)] });
        } else {
            value.check("number");
            ctx.queue.push({ type: "style", value: "textSize", args: [value] });
        }

    
        return false;
    }

    static onUse(engine, token) { };
}
TextSizeTag.register()

class ForceStartTag extends Tag {
    static tagName = "$start";

    static onUse(engine, token) { }
}
ForceStartTag.register()

class UseTag extends Tag {
    static tagName = "@use";
    static argAmount = 1;

    static CONTENT_PLACEHOLDER = "<Content>";

    static hasContent(mixinBody) {
        return mixinBody.includes(UseTag.CONTENT_PLACEHOLDER);
    }

    /**
     * Expands one use of a mixin: substitutes typed placeholders (<String>,
     * <Number:2>, ...) with the given arguments and, if `content` is not
     * null, replaces <Content> (outside of tags) with it.
     * @param {string} name mixin name (for error messages)
     * @param {string} mixinBody
     * @param {TagArgument[]} substitutions
     * @param {string | null} content
     * @returns {string}
     */
    static expand(name, mixinBody, substitutions, content) {
        let expanded = "";
        let argIndex = 0;

        let inTag = false;
        let inDoubleString = false;
        let inSingleString = false;

        const placeholderPattern = /<(String|Number|Color|Boolean)(?::(\d+))?(?:\s*\|\s*(.*?)\s*)?>/y;

        for (let i = 0; i < mixinBody.length; i++) {

            // escaped character
            if (mixinBody[i] === "\\" && i + 1 < mixinBody.length) {
                expanded += mixinBody[i];
                expanded += mixinBody[++i];
                continue;
            }

            const ch = mixinBody[i];

            // update parser state
            if (inTag) {
                if (ch === '"' && !inSingleString) {
                    inDoubleString = !inDoubleString;
                    expanded += ch;
                    continue;
                }

                if (ch === "'" && !inDoubleString) {
                    inSingleString = !inSingleString;
                    expanded += ch;
                    continue;
                }

                if (!inDoubleString && !inSingleString && ch === "]") {
                    inTag = false;
                    expanded += ch;
                    continue;
                }
            } else if (ch === "[") {
                inTag = true;
                expanded += ch;
                continue;
            }

            if (!inTag && content !== null && mixinBody.startsWith(UseTag.CONTENT_PLACEHOLDER, i)) {
                expanded += content;
                i += UseTag.CONTENT_PLACEHOLDER.length - 1;
                continue;
            }

            placeholderPattern.lastIndex = i;
            const placeholderMatch = placeholderPattern.exec(mixinBody);

            if (placeholderMatch !== null) {
                const typeName = placeholderMatch[1];
                const matched = typeName.toLowerCase();

                const explicitIndex =
                    placeholderMatch[2] !== undefined
                        ? Number(placeholderMatch[2])
                        : null;

                const defaultRaw = placeholderMatch[3];

                let defaultValue;

                if (defaultRaw !== undefined) {
                    defaultValue = TagArgument.parse(defaultRaw);
                    if (defaultValue !== undefined) {
                        defaultValue.check(matched);
                    }
                }

                let value;

                if (explicitIndex !== null) {
                    if (explicitIndex < 1) {
                        throw new SuperTypeError(
                            `Mixin "${name}" placeholder <${typeName}:${explicitIndex}> index must be >= 1`
                        );
                    }

                    // Only arguments of this type participate in :N indexing.
                    const matchingArgs = substitutions.filter(
                        arg => arg !== undefined && arg.type === matched
                    );

                    value = matchingArgs[explicitIndex - 1];

                    // No argument at this index -> use the default if one exists.
                    if (value === undefined) {
                        if (defaultValue !== undefined) {
                            value = defaultValue;
                        } else {
                            throw new SuperTypeError(
                                `Mixin "${name}" expected at least ${explicitIndex} ${matched} argument(s), got ${matchingArgs.length}`
                            );
                        }
                    }
                } else {
                    // Bare placeholders consume the next positional argument.
                    value = substitutions[argIndex];

                    // undefined means the argument was not passed, so a default
                    // is allowed to replace it.
                    if (value === undefined) {
                        if (defaultValue !== undefined) {
                            value = defaultValue;
                        } else {
                            throw new SuperTypeError(
                                `Mixin "${name}" expected argument #${argIndex + 1}`
                            );
                        }
                    } else {
                        // A supplied argument still has to be the correct type.
                        value.check(matched);
                    }
                }

                switch (matched) {

                    case "string":
                        if (inTag) {
                            expanded += `"${value.value
                                .replace(/\\/g, "\\\\")
                                .replace(/"/g, '\\"')}"`;
                        } else {
                            expanded += value.value
                                .replaceAll(/\\/g, "\\\\")
                                .replaceAll(/\[/g, "\\[")
                                .replaceAll(/\]/g, "\\]")
                                .replaceAll(/\\-/g, "\-")
                                .replaceAll(/\\\*/g, "\*")
                                .replaceAll(/\\\//g, "\/")
                                .replaceAll(/\\_/g, "\_")
                        }
                        break;

                    case "number":
                        expanded += value.raw ?? String(value.value);
                        break;

                    case "color":
                        expanded += value.raw ?? value.value;
                        break;

                    case "boolean":
                        expanded += value.raw ?? String(value.value);
                        break;
                }

                i += placeholderMatch[0].length - 1;

                // Only positional placeholders consume an argument slot.
                if (explicitIndex === null) {
                    argIndex++;
                }

                continue;
            }

            expanded += ch;
        }


        return expanded;
    }

    static lookupMixin(engine, nameText) {
        return engine.mixins[(nameText ?? "").replace(/^"|"$/g, "")];
    }

    /**
     * Replaces every <Content> in `text` that sits outside a tag and
     * outside a nested [@use] block (those belong to the nested block).
     * @returns {{text: string, found: boolean}}
     */
    static fillContent(engine, text, replacement) {
        let out = "";
        let found = false;
        let i = 0;

        while (i < text.length) {
            if (text[i] === "\\" && i + 1 < text.length) {
                out += text[i] + text[i + 1];
                i += 2;
                continue;
            }

            if (text[i] === "[") {
                const tag = engine.readTag(text, i);

                if (tag !== null) {
                    const close = tag.name === "@use" ? UseTag.findBlockEnd(engine, text, i) : null;
                    const stop = close === null ? tag.end : close.end;
                    out += text.slice(i, stop + 1);
                    i = stop + 1;
                    continue;
                }
            }

            if (text.startsWith(UseTag.CONTENT_PLACEHOLDER, i)) {
                out += replacement;
                found = true;
                i += UseTag.CONTENT_PLACEHOLDER.length;
                continue;
            }

            out += text[i++];
        }

        return { text: out, found };
    }

    /**
     * Finds the `[@use end]` matching the `[@use ...]` at openIndex, or
     * null if that use is not a block. A use is a block when
     *   - its mixin contains <Content> (the block body fills the mixin), or
     *   - the block body contains <Content> (the mixin fills the block).
     * Nested uses only count as openers if they are blocks themselves.
     * @returns {{start: number, end: number, openEnd: number} | null}
     */
    static findBlockEnd(engine, body, openIndex) {
        const open = engine.readTag(body, openIndex);
        if (open === null || open.name !== "@use" || open.parts[0] === "end") return null;

        const mixin = UseTag.lookupMixin(engine, open.parts[0]);
        if (mixin === undefined) return null;

        let depth = 1;

        const close = engine.scanTags(body, open.end + 1, tag => {
            if (tag.name !== "@use") return undefined;

            if (tag.parts[0] === "end") {
                return --depth === 0 ? tag : undefined;
            }

            if (UseTag.findBlockEnd(engine, body, tag.start) !== null) depth++;
            return undefined;
        });

        if (close === null) return null;

        if (!UseTag.hasContent(mixin)) {
            const inner = body.slice(open.end + 1, close.start);
            if (!UseTag.fillContent(engine, inner, "").found) return null;
        }

        return { start: close.start, end: close.end, openEnd: open.end };
    }

    static onTokenization(rawArgs, ctx) {
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);

        if (Tag.readSpecific(specifics, "end") === "end") {
            throw new SuperTypeError("Unexpected [@use end] with no matching wrapped [@use]");
        }

        const nameArg = args[0];
        nameArg.check("string");

        const mixinBody = ctx.engine.mixins[nameArg.value];
        if (mixinBody === undefined) {
            throw new SuperTypeError(`Mixin not found: ${nameArg.value}`);
        }

        const hasContent = UseTag.hasContent(mixinBody);
        const close = UseTag.findBlockEnd(ctx.engine, ctx.body, ctx.index);

        if (close === null && hasContent) {
            throw new SuperTypeError(`Mixin "${nameArg.value}" uses <Content> but has no matching [@use end]`);
        }

        let block = null;

        if (close !== null) {
            block = ctx.body.slice(close.openEnd + 1, close.start);
            ctx.skipTo = close.end + 1;
        }

        const substitutions = args.slice(1);
        let expanded;

        if (hasContent) {
            // mixin wraps the block: the block body fills the mixin's <Content>
            expanded = UseTag.expand(nameArg.value, mixinBody, substitutions, block);
        } else {
            expanded = UseTag.expand(nameArg.value, mixinBody, substitutions, null);

            // block wraps the mixin: the mixin's output fills the block's <Content>
            if (block !== null) expanded = UseTag.fillContent(ctx.engine, block, expanded).text;
        }

        expanded = expanded.replace(/\n[ \t]+/g, "\n");

        expanded = ctx.engine.runExtractBlockHooksSync(expanded);

        ctx.queue.push(...ctx.engine.tokenize(expanded));

        return false;
    }
}
UseTag.register()

class ImportTag extends Tag {
    static tagName = "@import";

    static async extractBlock(rawArgs, content, ctx) {
        const filePaths = content.split("\n").map(line => line.trim()).filter(line => line.length > 0);

        for (const filePath of filePaths) {
            const dummy = document.createElement("div");

            const importedEngine = new SuperType(dummy, ctx.engine.functions);

            await importedEngine.load(filePath).then(() => {
                const pages = importedEngine.pages;
                const mixins = importedEngine.mixins;

                for (const [name, tokens] of Object.entries(pages)) {
                    const importName = importedEngine.fileName + "-" + name;
                    if (ctx.engine.pages[importName] !== undefined) throw new SuperTypeError(`Duplicate page name in imported file: ${name}`);
                    ctx.engine.pages[importName] = tokens;
                }

                for (const [name, tokens] of Object.entries(mixins)) {
                    if (ctx.engine.mixins[name] !== undefined) throw new SuperTypeError(`Duplicate mixin name in imported file: ${name}`);
                    ctx.engine.mixins[name] = tokens;
                }
            })
        }
    }

    static onUse(engine, token) {
    }
}
ImportTag.register()

class RawTag extends Tag {
    static tagName = "raw";

    static onTokenization(rawArgs, ctx) {
        const parsed = super.onTokenization(rawArgs, ctx);
        const specific = Tag.readSpecific(parsed.specifics, "end");

        ctx.engine.state.rawMode = specific === undefined;

        return parsed;
    }

    static onUse(engine, token) { }
}
RawTag.register()

class IgnoreTag extends Tag {
    static tagName = "ignore";

    static onUse(engine, token) {
        engine.tagIOHandle(token, () => {
            engine.state.ignoreCustomDelays = true;
        }, () => {
            engine.state.ignoreCustomDelays = false;
        })
    }
}
IgnoreTag.register()

class InstantTag extends Tag {
    static tagName = "instant";

    static onUse(engine, token) {
        engine.tagIOHandle(token, () => {
            engine.header.instant = true;
        }, () => {
            engine.header.instant = false;
        })
    }
}
InstantTag.register()

class RemoveLastTag extends Tag {
    static tagName = "removelast";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs, this.argAmount);
        const [number] = parsed.args;
        number.check("number");

        if (Tag.readSpecific(parsed.specifics, "instant") !== undefined) return parsed;

        for (let i = 0; i < number.value; i++) {
            ctx.queue.push({
                type: "tag",
                name: "removelast",
                args: [new TagArgument("number", 1)],
                specifics: ["instant"],
            });
        }

        return false;
    }

    static onUse(engine, token) {
        engine.addRenderTime(engine.currentCharDelay());
    }

    static onRender(engine, token) {
        if (engine.state.fragment && engine.state.fragment.childNodes.length) {
            engine.target.appendChild(engine.state.fragment);
        }

        let count = token.args[0];

        while (count.value > 0 && engine.target.lastChild) {

            const span = engine.target.lastChild;

            if (span.nodeType !== Node.ELEMENT_NODE) {
                engine.target.removeChild(span);
                continue;
            }

            const text = span.firstChild;

            if (!text) {
                engine.target.removeChild(span);
                continue;
            }

            const remove = Math.min(count.value, text.length);

            text.deleteData(text.length - remove, remove);

            count.value -= remove;

            if (text.length === 0) {
                engine.target.removeChild(span);
            }
        }

        engine.resetSpanTextStyle();
    }
}
RemoveLastTag.register()

class CustomTag extends Tag {
    static tagName = "custom";
    static argAmount = 2;

    static onUse(engine, token) {
        let name = token.args[0];
        let delay = token.args[1];

        if (name === undefined) throw new SuperTypeError("Missing custom tag name");
        if (delay === undefined) throw new SuperTypeError("Missing custom tag delay");

        name.check("string");
        delay.check("number");

        if(name.value == "\\n") engine.state.newlineDelay = delay.value;
        else engine.header.customDelays[name.value] = delay.value;
    }
}
CustomTag.register()

class CustomRemoveTag extends Tag {
    static tagName = "customremove";
    static argAmount = 1;

    static onUse(engine, token) {
        const name = token.args[0];
        name.check("string");

        if (engine.header.customDelays[name.value] === undefined) return;

        delete engine.header.customDelays[name.value];
    }
}
CustomRemoveTag.register()

class FunctionTag extends Tag {
    static tagName = "function";
    static argAmount = 1;

    static onUse(engine, token) {
        const funcName = token.args[0];
        if (funcName === undefined) throw new SuperTypeError("Missing function name");
        funcName.check("string");

        const func = engine.functions.get(funcName.value);

        if (!func) throw new SuperTypeError(`Function not found: ${funcName.value}`)

        engine.state.scrollCount = engine.maxScrollCount;
        func(engine, token);
    }
}
FunctionTag.register()

class TabTag extends Tag {
    static tagName = "tab";
    static argAmount = 1;

    static onUse(engine, token) {

        const [value] = token.args;

        value.check("number");
        Tag.readSpecific(token.specifics, "fill");

        engine.addRenderTime(engine.fetchDelay(" "));
    }

    static onRender(engine, token) {
        const [value] = token.args;

        if (token.specifics.includes("fill")) engine.renderCharacter(" ".repeat(value.value), token.style);
        else engine.renderRaw("&nbsp;".repeat(value.value));
    }
}
TabTag.register()

class GopageTag extends Tag {
    static tagName = "gopage";
    static argAmount = 2;

    static onUse(engine, token) {
        const pageName = token.args[0];
        pageName.check("string");

        if (engine.header.previewMode) return;

        const text = token.args[1];
        text.check("string");

        Tag.readSpecific(token.specifics, "keep");
    }

    static onRender(engine, token) {
        const pageName = token.args[0];

        if(engine.pages[pageName.value] === undefined) throw new SuperTypeError(`Page not found: ${pageName.value}`);

        if (engine.header.previewMode) {
            let charCount = engine.header.wordWrap;
            if (charCount === undefined) {

                const fontSize = parseFloat(getComputedStyle(engine.target).fontSize);
                const targetWidth = engine.target.clientWidth;
                charCount = Math.floor(targetWidth / fontSize);
            }

            engine.renderRaw(`<br>${pageName.value} ${"=".repeat(charCount)}<br>`)
            engine.openPage(pageName.value);
            return;
        }

        const text = token.args[1];
        const keep = token.specifics.includes("keep");

        let button = document.createElement("div");
        button.classList.add("button");
        button.textContent = "▌" + text.value;

        button.addEventListener("click", () => {
            if (keep === false) {
                engine.clearTargetHTML();
                engine.resetSpanTextStyle();
            }
            engine.openPage(pageName.value);
        });

        engine.appendToTarget(button);
    }
}
GopageTag.register()

class ForcePageTag extends Tag {
    static tagName = "$page";
    static argAmount = 1;

    static onUse(engine, token) {
        const [pageName] = token.args;

        pageName.check("string");
        const keep = Tag.readSpecific(token.specifics, "keep");

        if (engine.pages[pageName.value] === undefined) throw new SuperTypeError(`Page not found: ${pageName.value}`);

        if(keep === undefined) engine.clearTargetHTML();
        engine.openPage(pageName.value);
    }
}
ForcePageTag.register()

class ColorTag extends Tag {
    static tagName = "color";
    static argAmount = 1;

    static onUse(engine, token) {
        const value = token.args[0];
        const reset = Tag.readSpecific(token.specifics, "reset") === "reset";

        if (reset) {
            engine.state.currentColor = engine.header.textColor;
        } else {
            if (value === undefined) throw new SuperTypeError("Missing color value");
            if (!value.is("color")) throw new SuperTypeError(`Invalid color value: Expected color or reset, got ${value.type}`);
            engine.state.currentColor = value.value;
        }

        engine.resetSpanTextStyle();
    }
}
ColorTag.register()

class BgTag extends Tag {
    static tagName = "bg";
    static argAmount = 1;

    static onUse(engine, token) {
        const value = token.args[0];
        const reset = Tag.readSpecific(token.specifics, "reset") === "reset";

        if (reset) {
            engine.state.currentBg = engine.header.backgroundColor;
        } else {
            if (value === undefined) throw new SuperTypeError("Missing background color value");
            if (!value.is("color")) throw new SuperTypeError(`Invalid background color value: Expected color or reset, got ${value.type}`);
            engine.state.currentBg = value.value;
        }

        engine.resetSpanTextStyle();
    }
}
BgTag.register()

class ResetColorsTag extends Tag {
    static tagName = "resetcolors";

    static onUse(engine, token) {
        engine.state.currentColor = engine.header.textColor;
        engine.state.currentBg = engine.header.backgroundColor;

        engine.resetSpanTextStyle();
    }
}
ResetColorsTag.register()

class SpeedTag extends Tag {
    static tagName = "speed";
    static argAmount = 1;

    static onUse(engine, token) {
        const value = token.args[0];

        value.check("number");
        const override = Tag.readSpecific(token.specifics, "override");

        engine.header.charDelay = value.value;
        if (override !== undefined) engine.state.tagSpeedOverride = true;
    }
}
SpeedTag.register()

class SpeedDefaultTag extends Tag {
    static tagName = "speeddefault";

    static onUse(engine, token) {
        engine.header.charDelay = engine.state.charDelay;
        engine.state.tagSpeedOverride = false;
    }
}
SpeedDefaultTag.register();

class RepeatTag extends Tag {
    static tagName = "repeat";
    static argAmount = 2;

    static blockOpenArgsPattern = String.raw`-?\d+(?:\.\d+)?(?:\s+instant)?`;

    static extractBlock(rawArgs, content, ctx) {
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const [count] = args;
        const instant = Tag.readSpecific(specifics, "instant");

        count.check("number");

        let result = "";

        if (instant !== undefined) result += "[$instant]";

        result += content.repeat(count.value);

        if (instant !== undefined) result += "[$instant off]";

        return result;
    }

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs, this.argAmount);
        const [value, count] = parsed.args;

        value.check("string");
        count.check("number");

        if (Tag.readSpecific(parsed.specifics, "instant") === undefined) {
            for (let i = 0; i < count.value; i++) {
                ctx.queue.push({
                    type: "character",
                    value: value.value
                });
            }

            return false;
        }

        return parsed;
    }

    static onUse(engine, token) {
        const [value, count] = token.args;
        engine.renderCharacter(value.value.repeat(count.value), token.style);
    }
}
RepeatTag.register();

class ForceInstantTag extends Tag {
    static tagName = "$instant";

    static onUse(engine, token) {
        engine.tagIOHandle(token, () => {
            engine.state.userInstantOverride = true;
        }, () => {
            engine.state.userInstantOverride = false;
        })
    }
}
ForceInstantTag.register();

class NewlineTag extends Tag {
    static tagName = "newline";

    static onUse(engine, token) {
        const instant = Tag.readSpecific(token.specifics, "instant");

        if (instant === undefined) engine.addRenderTime(engine.state.newlineDelay);
        engine.state.scrollCount = engine.maxScrollCount;
        engine.state.lineWidth = 0;
        engine.state.inWord = false;
    }

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs);

        // make sticky the default. rename old to "eagerly"
        const mode = Tag.readSpecific(parsed.specifics, "instant", "sticky");

        if (mode !== "sticky") return parsed;

        // sticky: pay the newline delay first, then break instantly
        ctx.queue.push({
            type: "tag",
            name: "!payload",
            payload: {
                onUse: (engine) => engine.addRenderTime(engine.state.newlineDelay)
            }
        });

        ctx.queue.push({
            type: "tag",
            name: "newline",
            args: [],
            specifics: ["instant"]
        });

        return false;
    }

    static onRender(engine, token) {
        engine.renderRaw("<br>");
    }
}
NewlineTag.register();

class LinebreakTag extends Tag {
    static tagName = "linebreak";

    static onUse(engine, token) {
        const mode = Tag.readSpecific(token.specifics, "instant", "sticky");

        if (mode === undefined) {
            engine.addRenderTime(engine.state.newlineDelay);
        } else if (mode === "sticky") {
            engine.state.stickyDelay += engine.state.newlineDelay;
        }

        engine.state.scrollCount = engine.maxScrollCount;
        engine.state.lineWidth = 0;
        engine.state.inWord = false;
    }

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs);

        const mode = Tag.readSpecific(parsed.specifics, "instant", "sticky");

        if (mode !== "sticky") return parsed;

        // sticky: pay the newline delay first, then break instantly
        ctx.queue.push({
            type: "tag",
            name: "!payload",
            payload: {
                onUse: (engine) => engine.addRenderTime(engine.state.newlineDelay)
            }
        });

        ctx.queue.push({
            type: "tag",
            name: "linebreak",
            args: [],
            specifics: ["instant"]
        });

        return false;
    }

    static onRender(engine, token) {
        engine.renderRaw("<br><br>");
    }
}
LinebreakTag.register();

class SleepTag extends Tag {
    static tagName = "sleep";
    static argAmount = 1;

    static onUse(engine, token) {
        const value = token.args[0];

        value.check("number");
        engine.addRenderTime(value.value);
    }
}
SleepTag.register();

class GlitchTag extends Tag {
    static tagName = "glitch";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs, this.argAmount);
        const [value] = parsed.args;

        value.check("number");

        if (Tag.readSpecific(parsed.specifics, "group") !== undefined) return parsed;

        // expand temporary glitches into group glitches
        for (let i = 0; i < value.value; i++) {
            const tag = {
                type: "tag",
                name: "glitch",
                args: [new TagArgument("number", 1)],
                specifics: ["group"],
            }
            ctx.queue.push(tag);
        }

        return false;
    }

    static onUse(engine, token) {
        engine.addRenderTime(engine.currentCharDelay());
    }

    static onRender(engine, token) {
        const value = token.args[0];

        for (let i = 0; i < value.value; i++) {
            if (engine.state.inWord !== true) {
                engine.maybeBreakBeforeWord({ value: "0", style: token.style });
            }
            engine.state.inWord = true;
            engine.createGlitch(token.style);
        }
    }
}
GlitchTag.register();

class JitterTag extends Tag {
    static tagName = "jitter";
    static argAmount = 2;

    static jitters = {};

    static onTokenization(rawArgs, ctx) {
        const parsed = TagArgument.parseAll(rawArgs, this.argAmount);
        const [value, strength] = parsed.args;

        value.check("string");
        strength.check("number");

        const mode = Tag.readSpecific(parsed.specifics, "group", "shared");

        if (mode === "group") return parsed;

        const sharedID = mode === "shared"
            ? Math.random().toString(36).substr(2, 9)
            : undefined;

        for (const ch of value.value) {
            const tagToken = {
                type: "tag",
                name: "jitter",
                args: [
                    new TagArgument("string", ch),
                    new TagArgument("number", strength.value)
                ],
                specifics: ["group"],
            };

            if (sharedID !== undefined) tagToken.sharedID = sharedID;

            ctx.queue.push(tagToken);
        }

        return false;
    }

    static onUse(engine, token) {
        const value = token.args[0];

        engine.addRenderTime(engine.fetchDelay(value.value));
    }

    static onRender(engine, token) {
        const value = token.args[0];
        const strength = token.args[1];

        engine.createJitter(
            value.value,
            strength.value,
            token.style,
            token?.sharedID
        );
    }
}
JitterTag.register();

class UnscrambleTag extends Tag {
    static tagName = "unscramble";
    static argAmount = 3;
    static unscrambles = {};

    static onTokenization(rawArgs, ctx) {
        const { args } = TagArgument.parseAll(rawArgs, this.argAmount);
        const [value, num1, num2] = args;

        if (value === undefined) throw new SuperTypeError("Missing unscramble value");
        if (num1 === undefined) throw new SuperTypeError("Missing unscramble min time");
        if (!num2.is("none") && num1.value > num2.value) throw new SuperTypeError("Unscramble min time cannot be greater than max time");

        value.check("string");
        num1.check("number");
        if (!num2.is("none")) num2.check("number");

        for (const ch of value.value) {
            const tk = {
                type: "tag",
                name: "unscramble",
                args: [
                    new TagArgument("string", ch),
                    new TagArgument("number", num1.value)
                ],
            };

            if (!num2.is("none")) tk.args.push(new TagArgument("number", num2.value));

            ctx.queue.push(tk);
        }

        return false;
    }

    static onUse(engine, token) {
        const [value, num1, num2] = token.args;

        value.check("string");
        num1.check("number");

        if (!num2.is("none")) num2.check("number");

        // Per-character setup.
        const id = Math.random().toString(36).substr(2, 9);

        const min = num1.value;
        const max = num2.is("none") ? min : num2.value;

        let trueValue = value.value;

        if(engine.state.accuracy < Math.random()){
            trueValue = SuperType.randomCharacter();
        }

        UnscrambleTag.unscrambles[id] = {
            text: trueValue,
            start: performance.now(),
            maxTime: max,
            times: value.value.split("").map(() =>
                min + Math.random() * (max - min)
            )
        };

        token.unscrambleID = id;

        engine.addRenderTime(engine.fetchDelay(value.value));
    }

    static onRender(engine, token) {
        const unscramble = UnscrambleTag.unscrambles[token.unscrambleID];

        if (!unscramble) return;

        const now = performance.now();

        const text = unscramble.text
            .split("")
            .map((char, i) => {
                if (char === " ") return " ";

                if (now - unscramble.start >= unscramble.times[i]) {
                    return char;
                }

                return SuperType.randomCharacter();
            })
            .join("");


        engine.resetSpanTextStyle();
        engine.renderCharacter(text, token.style);
        unscramble.textNode = engine.state.currentText;
        engine.resetSpanTextStyle();
    }
}
UnscrambleTag.register();

class ForceSeparateTag extends Tag {
    static tagName = "$separate";

    static onUse(engine, token) {

        engine.tagIOHandle(token, () => {
            engine.state.separateElements = true;
        }, () => {
            engine.state.separateElements = false;
        })
    }
} 
ForceSeparateTag.register();

class GradientTag extends Tag {
    static tagName = "gradient";
    static argAmount = 2;

    static onTokenization(rawArgs, ctx) {
        const { args } = TagArgument.parseAll(rawArgs, this.argAmount);
        const [text, css] = args;

        if (text === undefined) throw new SuperTypeError("Missing gradient text");
        if (css === undefined) throw new SuperTypeError("Missing gradient css");

        text.check("string");
        css.check("string");

        const stops = GradientTag.parseGradient(css.value);
        const chars = [...text.value];

        ctx.queue.push({
            type: "tag",
            name: "!payload",
            payload: {
                onUse: (engine, token) => {
                    if (engine.state.gradientColorStack === undefined) engine.state.gradientColorStack = [];
                    engine.state.gradientColorStack.push(engine.state.currentColor);
                }
            }
        })
    

        for (let i = 0; i < chars.length; i++) {
            const t = chars.length === 1 ? 0 : i / (chars.length - 1);
            const color = GradientTag.sampleGradient(stops, t);

            ctx.queue.push({
                type: "tag",
                name: "!payload",
                args: [new TagArgument("color", color)],
                payload: {
                    onUse: (engine, token) => {
                        engine.state.currentColor = token.args[0].value;
                    }
                }
            });

            ctx.queue.push({ type: "character", value: chars[i] });
        }

        ctx.queue.push({
            type: "tag",
            name: "!payload",
            payload: {
                onUse: (engine, token) => {
                    const stack = engine.state.gradientColorStack;
                    if (stack && stack.length) engine.state.currentColor = stack.pop();
                }
            }
        });

        return false;
    }
    static parseGradient(css) {
        const parts = GradientTag.splitTopLevel(css.trim());

        let stopParts = parts;

        // Optional leading angle/direction, e.g. "90deg" or "to right".
        if (parts.length && /^-?\d+(\.\d+)?(deg|grad|rad|turn)$|^to\s+\w/i.test(parts[0].trim())) {
            stopParts = parts.slice(1);
        }

        if (stopParts.length < 2) {
            throw new SuperTypeError(`Invalid gradient css: Need at least 2 color stops, got ${stopParts.length}`);
        }

        const stops = stopParts.map(part => {
            const trimmed = part.trim();
            const posMatch = trimmed.match(/^(.*?)(?:\s+(-?\d+(?:\.\d+)?)%)?$/);

            return {
                color: GradientTag.parseColor(posMatch[1].trim()),
                position: posMatch[2] !== undefined ? parseFloat(posMatch[2]) / 100 : null
            };
        });

        const n = stops.length;
        stops.forEach((stop, i) => {
            if (stop.position === null) stop.position = n === 1 ? 0 : i / (n - 1);
        });

        return stops;
    }

    static splitTopLevel(str) {
        const parts = [];
        let depth = 0;
        let current = "";

        for (const ch of str) {
            if (ch === "(") depth++;
            if (ch === ")") depth--;

            if (ch === "," && depth === 0) {
                parts.push(current);
                current = "";
            } else {
                current += ch;
            }
        }

        if (current.trim() !== "") parts.push(current);

        return parts;
    }

    static parseColor(str) {
        if (/^#[0-9a-fA-F]{6}$/.test(str)) {
            return [
                parseInt(str.slice(1, 3), 16),
                parseInt(str.slice(3, 5), 16),
                parseInt(str.slice(5, 7), 16)
            ];
        }

        if (/^#[0-9a-fA-F]{3}$/.test(str)) {
            return [
                parseInt(str[1] + str[1], 16),
                parseInt(str[2] + str[2], 16),
                parseInt(str[3] + str[3], 16)
            ];
        }

        const rgbMatch = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[\d.]+\s*)?\)$/i);
        if (rgbMatch) {
            return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
        }

        const named = GradientTag.namedColors[str.toLowerCase()];
        if (named) return named;

        throw new SuperTypeError(`Invalid gradient color: ${str}`);
    }

    static sampleGradient(stops, t) {
        t = Math.max(0, Math.min(1, t));

        if (t <= stops[0].position) return GradientTag.rgbToHex(stops[0].color);
        if (t >= stops[stops.length - 1].position) return GradientTag.rgbToHex(stops[stops.length - 1].color);

        for (let i = 0; i < stops.length - 1; i++) {
            const a = stops[i];
            const b = stops[i + 1];

            if (t >= a.position && t <= b.position) {
                const span = b.position - a.position;
                const localT = span === 0 ? 0 : (t - a.position) / span;

                return GradientTag.rgbToHex([
                    Math.round(a.color[0] + (b.color[0] - a.color[0]) * localT),
                    Math.round(a.color[1] + (b.color[1] - a.color[1]) * localT),
                    Math.round(a.color[2] + (b.color[2] - a.color[2]) * localT)
                ]);
            }
        }

        return GradientTag.rgbToHex(stops[stops.length - 1].color);
    }

    static rgbToHex([r, g, b]) {
        const clamp = v => Math.max(0, Math.min(255, v));
        return "#" + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, "0")).join("");
    }

    static namedColors = {
        red: [255, 0, 0], blue: [0, 0, 255], green: [0, 128, 0], yellow: [255, 255, 0],
        orange: [255, 165, 0], purple: [128, 0, 128], pink: [255, 192, 203], black: [0, 0, 0],
        white: [255, 255, 255], cyan: [0, 255, 255], magenta: [255, 0, 255], lime: [0, 255, 0],
        gray: [128, 128, 128], grey: [128, 128, 128], violet: [238, 130, 238], indigo: [75, 0, 130],
        gold: [255, 215, 0], silver: [192, 192, 192], navy: [0, 0, 128], teal: [0, 128, 128],
        maroon: [128, 0, 0], olive: [128, 128, 0], coral: [255, 127, 80], salmon: [250, 128, 114],
        crimson: [220, 20, 60], turquoise: [64, 224, 208], lavender: [230, 230, 250]
    };
}
GradientTag.register();

// 
/**
 * @description cannot be used by the user, used to run javascript code
 *  @example
 *  engine.insertToken({
 *      type: "tag",
 *      name: "!payload",
 *      payload: {
 *          onUse: (engine, token) => {
 *              console.log("on use payload!");
 *          },
 *          onRender: (engine, token) => {
 *              console.log("on render payload!");
 *          }
 *      }
 *  })
*/
class BangPayloadTag extends Tag {
    static tagName = "!payload";

    static onUse(engine, token) {
        if(token.payload == undefined) throw new SuperTypeError("Missing payload");
        if(token.payload.onUse !== undefined) token.payload.onUse(engine, token);
    }

    static onRender(engine, token) {
        if(token.payload == undefined) throw new SuperTypeError("Missing payload");
        if(token.payload.onRender !== undefined) token.payload.onRender(engine, token);
    }
}
BangPayloadTag.register();

class AccuracyTag extends Tag {
    static tagName = "accuracy";
    static argAmount = 1;

    static onUse(engine, token) {
        const value = token.args[0];

        if (value === undefined) throw new SuperTypeError("Missing accuracy value");
        value.check("number");

        if(value.value < 0 || value.value > 1) throw new SuperTypeError(`Invalid accuracy value: Expected number between 0 and 1, got ${value.value}`);

        engine.state.accuracy = value.value;
    }
}
AccuracyTag.register();

class PageTag extends Tag {
    static tagName = "page";
    static argAmount = 1;

    static routeToPage(engine, token, index) {
        const arg = token.args[0];

        const specific = Tag.readSpecific(token.specifics, "end");

        if (arg.is("none")) {
            if (specific === "end") return "root";
            throw new SuperTypeError(`Missing page name at token index ${index}`);
        }

        if (arg.type === "string") {
            const name = arg.value;

            if (name === "root") {
                throw new SuperTypeError(`Invalid page name at token index ${index}: 'root' is reserved`);
            }

            if (engine.pages[name] !== undefined) {
                throw new SuperTypeError(`Duplicate page name at token index ${index}: ${name}`);
            }

            engine.pages[name] = [];

            return name;
        }

        throw new SuperTypeError(`Invalid page argument token index ${index}: Expected String or end, got ${arg.type}`);
    }
}
PageTag.register();

class MixinTag extends Tag {
    static tagName = "mixin";

    static extractBlock(rawArgs, content, ctx) {
        const args = TagArgument.parseAll(rawArgs).args;

        const name = args[0];

        name.check("string")
        
        if (ctx.engine.mixins[name] !== undefined) {
            throw new SuperTypeError(`Duplicate mixin name: ${name}`);
        }

        ctx.engine.mixins[name] = content;

        return ""; // remove from the body entirely
    }
}
MixinTag.register();

class SwapTag extends Tag {
    static tagName = "swap";

    static onUse(engine, token) {
        let bg = new String(engine.state.currentBg);
        let color = new String(engine.state.currentColor);
        
        engine.state.currentBg = color.toString();
        engine.state.currentColor = bg.toString();
    }
}
SwapTag.register();

class ForceScrollTag extends Tag {
    static tagName = "$scroll";

    static onUse(engine, token) {
        engine.state.scrollCount = engine.maxScrollCount;
    }
}
ForceScrollTag.register();

class BoldTag extends Tag {
    static tagName = "bold";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx){
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const token = { specifics }

        ctx.engine.tagIOHandle(token, () => {
            ctx.queue.push({ type: "style", value: "bold" });
        }, () => {
            ctx.queue.push({ type: "style", value: "bold" });
        })

        return false;
    }
}
BoldTag.register();

class ItalicTag extends Tag {
    static tagName = "italic";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx){
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const token = { specifics }

        ctx.engine.tagIOHandle(token, () => {
            ctx.queue.push({ type: "style", value: "italic" });
        }, () => {
            ctx.queue.push({ type: "style", value: "italic" });
        })

        return false;
    }
}
ItalicTag.register();

class StrikeTag extends Tag {
    static tagName = "strike";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx){
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const token = { specifics }

        ctx.engine.tagIOHandle(token, () => {
            ctx.queue.push({ type: "style", value: "strikethrough" });
        }, () => {
            ctx.queue.push({ type: "style", value: "strikethrough" });
        })

        return false;
    }
}
StrikeTag.register();

class UnderlineTag extends Tag {
    static tagName = "underline";
    static argAmount = 1;

    static onTokenization(rawArgs, ctx){
        const { args, specifics } = TagArgument.parseAll(rawArgs, this.argAmount);
        const token = { specifics }

        ctx.engine.tagIOHandle(token, () => {
            ctx.queue.push({ type: "style", value: "underline" });
        }, () => {
            ctx.queue.push({ type: "style", value: "underline" });
        })

        return false;
    }
}
UnderlineTag.register();

export class SuperType {
    static MAX_CHARACTERS_PER_FRAME = 200;
    static SPECIFIC_TYPES = ["reset", "override", "default", "group", "end", "instant", "off", "shared", "fill", "keep", "on", "sticky"];

    static randomCharacters = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "!", "@", "#", "$", "%", "&", "\\", "<", ">", "?"];

    static randomCharacter() {
        return SuperType.randomCharacters[Math.floor(Math.random() * SuperType.randomCharacters.length)];
    }

    /**
     * Registry of tag name -> Tag class. Populated via SuperType.registerTag().
     */
    static tags = new Map();

    static parseHeader(blockContent) {
        const lines = blockContent.split(/\r?\n/);

        const result = {};
        const stack = [result];

        let errors = [];

        const addError = (line, col, message) => {
            errors.push({
                line,
                col,
                message,
                context: lines[line] ?? ""
            });
        };


        const parseKey = (key) => {
            key = key.trim().replace(/^"|"$/g, "");

            if (/^-?\d+(\.\d+)?$/.test(key)) {
                return Number(key);
            }

            return key;
        };

        const parseValue = (value, lineIdx, colIdx) => {
            value = value.trim();

            // number
            if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);


            // boolean
            if (value === "true") return true;
            if (value === "false") return false;

            // hex color
            if (/^#[0-9a-fA-F]{6}$/.test(value)) return new Color(value).toString();


            // RGB color
            if (/^\d{1,3},\d{1,3},\d{1,3}$/.test(value)) {
                const [r, g, b] = value.split(/,/).map(Number);

                if (
                    r >= 0 && r <= 255 &&
                    g >= 0 && g <= 255 &&
                    b >= 0 && b <= 255
                ) {
                    return new Color(r, g, b).toString();
                }

                addError(lineIdx, colIdx, `Invalid RGB color: ${value}`);
                return null;
            }


            // string
            if (value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1);


            addError(lineIdx, colIdx, `Invalid value: ${value}`);
            return null;
        };


        for (let i = 0; i < lines.length; i++) {
            let line = lines[i].trim();

            if (!line) continue;


            // closing block
            if (line === "}") {
                if (stack.length > 1) {
                    stack.pop();
                } else {
                    addError(i, 0, "Unexpected '}'");
                }

                continue;
            }


            const match = line.match(/^(?:"([^"]+)"|([^:]+))\s*:\s*(.*)$/);

            if (!match) {
                addError(i, 0, `Invalid syntax: "${line}"`);
                continue;
            }


            const key = parseKey(match[1] ?? match[2]);
            const value = match[3].trim();


            // object start
            if (value === "{") {
                const obj = {};

                stack[stack.length - 1][key] = obj;

                stack.push(obj);

                continue;
            }


            const keyText = match[1] ?? match[2];

            const parsed = parseValue(
                value,
                i,
                keyText.length + 1
            );

            if (parsed !== null) {
                stack[stack.length - 1][key] = parsed;
            }
        }


        if (stack.length > 1) {
            addError(
                lines.length,
                0,
                "Missing closing '}'"
            );
        }


        return {
            parsed: result,
            errors
        };
    }

    glitchLoop = () => {
        for (const text of this.state.glitches) {
            text.data = SuperType.randomCharacter();
        }

        this._glitchFrame = requestAnimationFrame(this.glitchLoop);
    }

    jitterLoop = () => {
        for(const jitter of this.state.jitters) {
            jitter.textNode.parentElement.style.transform = `translate(${(Math.random() * 2 - 1) * (jitter.strength / 10)}px, ${(Math.random() * 2 - 1) * (jitter.strength / 10)}px)`;
        }

        // get shared jitters
        for(const jitters of Object.values(JitterTag.jitters)) {
            const transform = `translate(${(Math.random() * 2 - 1) * (jitters[0].strength / 10)}px, ${(Math.random() * 2 - 1) * (jitters[0].strength / 10)}px)`;
            jitters.forEach(jitter => {
                jitter.textNode.parentElement.style.transform = transform;
            })
        }

        this._jitterFrame = requestAnimationFrame(this.jitterLoop);
    }

    unscrambleLoop = () => {
        const now = performance.now();

        for (const [id, unscramble] of Object.entries(UnscrambleTag.unscrambles)) {
            if (!unscramble.textNode) continue;

            if (now - unscramble.start >= unscramble.maxTime) {
                unscramble.textNode.data = unscramble.text;
                delete UnscrambleTag.unscrambles[id];
                continue;
            }

            unscramble.textNode.data = unscramble.text
                .split("")
                .map((ch, i) => {
                    // if (ch === " ") return " ";
                    if (now - unscramble.start >= unscramble.times[i]) return ch;
                    return SuperType.randomCharacter();
                })
                .join("");
        }

        this._unscrambleFrame = requestAnimationFrame(this.unscrambleLoop);
    }

    clearLoops() {
        this.state.glitches = [];
        this.state.jitters = [];
        this.state.unscrambles = [];

        GlitchTag.glitches = {};
        JitterTag.jitters = {};
        UnscrambleTag.unscrambles = {};
    }

    /**
     * Fully tears down this instance: cancels all running rAF loops,
     * removes its DOM and event listeners, and clears any jitter/glitch/
     * unscramble bookkeeping it registered. Call this (or just construct a
     * new SuperType on the same target, which calls this automatically)
     * before discarding an instance - otherwise its animation loops keep
     * running forever and its DOM is never removed, causing effects like
     * jitter to visibly duplicate every time a new page/instance is opened
     * on top of it.
     */
    destroy() {
        cancelAnimationFrame(this._renderFrame);
        cancelAnimationFrame(this._glitchFrame);
        cancelAnimationFrame(this._jitterFrame);
        cancelAnimationFrame(this._unscrambleFrame);

        this.clearLoops();

        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
        }

        if (this._keydownHandler) {
            this.targetParent.removeEventListener("keydown", this._keydownHandler);
        }

        if (this._wheelHandler) {
            this.targetParent.removeEventListener("wheel", this._wheelHandler);
        }

        if (this.target && this.target.parentNode) {
            this.target.remove();
        }

        if (this.targetParent && this.targetParent.__superTypeInstance === this) {
            delete this.targetParent.__superTypeInstance;
        }
    }

    setResetTarget(page){
        localStorage.setItem("supertype-reset-target", page);
    }

    getResetTarget(){
        const target = localStorage.getItem("supertype-reset-target");
        return target;
    }

    removeResetTarget(){
        localStorage.removeItem("supertype-reset-target");
    }

    getRealColors(el) {
        let current = el;
        let bg = null;
        let fg = null;

        while (current && current !== document.documentElement) {
            const cs = getComputedStyle(current);

            // Only set bg if we haven't found a real one yet
            if (!bg) {
                const cBg = cs.backgroundColor;
                if (cBg !== "transparent" && cBg !== "rgba(0, 0, 0, 0)") {
                    bg = cBg;
                }
            }

            // Only set fg if we haven't found one yet
            if (!fg) {
                const cFg = cs.color;
                if (cFg !== "inherit") {
                    fg = cFg;
                }
            }

            // If we found both, stop early
            if (bg && fg) break;

            current = current.parentElement;
        }

        // fallback to body values
        const bodyCS = getComputedStyle(document.body);

        return {
            bg: bg || bodyCS.backgroundColor,
            fg: fg || bodyCS.color
        };
    }

    /**
     * @description Returns a hash of the engine.
     * @returns 
     */
    hash(){
        if(this.data === null) {
            throw new SuperTypeError("Cannot hash engine: File has not been loaded.");
        }

        let hash = 0x49dcb12a0beff322n;
        
        for (let i = 0; i < this.data.length; i++) {
            hash ^= BigInt(this.data.charCodeAt(i));
            hash = BigInt.asUintN(64, hash * 0x100000001b3n);
        }

        return hash.toString(16).padStart(16, "0");
    }

    static dispatchEvent = (name, id) => {
        document.dispatchEvent(new CustomEvent(name, {
            detail: { id: id }
        }));
    }

    /**
     * Control names that aren't key handlers in CONTROLS but are still valid
     * arguments to allowControls().
     */
    static SpecialControls = new Set(["selection", "all"]);

    /**
     * These controls are excluded from "all", they must be explicitly allowed
     */
    static ExcludeControlFromAll = new Set(["selection"]);


    get AllControls() {
        return new Set([
            ...this.CONTROLS.map(c => c.name),
            ...SuperType.SpecialControls
        ]);
    }

    CONTROLS = [
        {
            name: "pause",
            key: " ",
            disabled: false,
            onKeyPress: () => {
                this.paused() ? this.resume() : this.pause();
            },
        }, {
            name: "instant",
            key: "i",
            disabled: false,
            onKeyPress: () => {
                this.state.userInstantOverride = !this.state.userInstantOverride;
            }
        }, {
            name: "fastforward",
            key: "ArrowRight",
            disabled: false,
            onKeyPress: () => {
                this.state.userSpeedOverride = this.state.userSpeedOverride === null ? 2 : null;
            }
        }, {
            name: "reset",
            key: "r",
            allowCtrl: false,
            disabled: false,
            onKeyPress: () => {
                this.setResetTarget(this.state.page);
                location.reload();
            }
        }
    ]

    /**
     * Registers a custom control.
     * @param {string} name
     * @param {string} key - a KeyboardEvent.key value
     * @param {(engine: SuperType, event: KeyboardEvent) => void} fn
     */
    addControl(name, key, fn, { allowCtrl = false, excludeFromAll = false } = {}) {
        if (SuperType.SpecialControls.has(name)) {
            throw new SuperTypeError(`Control name "${name}" is reserved`);
        }

        if (this.CONTROLS.some(c => c.name === name)) {
            throw new SuperTypeError(`Control ${name} already exists`);
        }

        this.CONTROLS.push({
            name,
            key,
            allowCtrl,
            onKeyPress: fn
        });

        if(excludeFromAll){
            SuperType.ExcludeControlFromAll.add(name)
        }
    }

    disableControl(name){
        if(this.CONTROLS[name] == undefined) throw new SuperTypeError(`Control ${name} does not exist, or cannot be disabled`)
    }

    /**
     * 
     * @param {HTMLElement} target 
     */
    constructor(target, functions = {}) {
        this.data = null;
        this.header = null;
        this.body = null;
        this.pages = {
            root: []
        };
        this.startIndex = {};
        this.mixins = {};

        this.startCount = 0;
        this.maxScrollCount = 12;

        this.id = Array.from({ length: 20 }, () =>
            Math.floor(Math.random() * 16).toString(16)
        ).join("");

        this.allowedControls = new Set();
        this.disallowedControls = new Set();

        this.functions = new Map();

        for (const [name, func] of Object.entries(functions)) {
            if (typeof func !== "function") {
                throw new SuperTypeError(`Invalid function for ${name}: Expected function, got ${typeof func}`);
            }

            this.functions.set(name, func);
        }

        if (target.__superTypeInstance) {
            target.__superTypeInstance.destroy();
        }

        const div = document.createElement("div");
        div.classList.add("supertype");
        target.appendChild(div);

        this.targetParent = target;
        this.targetParent.style.marginBottom = "2ch";
        this.target = div;
        this.fileName = null;
        target.__superTypeInstance = this;

        this._containerWidth = null;
        this._fontBase = null;

        if (typeof ResizeObserver !== "undefined") {
            this._resizeObserver = new ResizeObserver(() => {
                this._containerWidth = null;
                this._fontBase = null; // font-size can be responsive too
            });
            this._resizeObserver.observe(this.target);
        }

        if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                this._fontBase = null;
            });
        }

        this._keydownHandler = (e) => {
            const controlsCheck = (value, key, { allowCtrl = false } = {}) => {
                if (!(this.allowedControls.has(value) || this.allowedControls.has("all"))) return false;
                if (e.key !== key) return false;
                if (!allowCtrl && (e.ctrlKey || e.metaKey)) return false;
                return true;
            }

            for(let i = 0; i < this.CONTROLS.length; i++){
                const entry = this.CONTROLS[i];
                if(controlsCheck(entry.name, entry.key, { allowCtrl: entry.allowCtrl })) entry.onKeyPress();
            }
        };

        this.targetParent.addEventListener("keydown", this._keydownHandler)

        if(document.getElementById("supertype-selection-color") === null){

            const style = document.createElement("style");
            style.id = "supertype-selection-color";

            document.head.appendChild(style);

            document.addEventListener("selectionchange", (e) => {
                const sel = document.getSelection();
                if (!sel.rangeCount) return;

                const anchorNode = sel.anchorNode;

                if (!anchorNode) return;

                const node = anchorNode.nodeType === 3
                    ? anchorNode.parentElement
                    : anchorNode;

                const real = this.getRealColors(node);

                style.textContent = `
                ::selection {
                    background-color: ${real.fg} !important;
                    color: ${real.bg} !important;
                }
                `;        
            });
        }

        this.target.style.whiteSpace = "pre-wrap";

        this.state = {
            token: 0,
            pausedAt: 0,
            nextTime: performance.now(),
            paused: false,
            page: "root",

            glitches: [],
            jitters: [],
            unscrambles: [],

            scrollCount: 0,
            lineWidth: 0,
            inWord: false,

            tagSpeedOverride: false,
            userSpeedOverride: null,
            userInstantOverride: false,

            charDelay: null,
            newlineDelay: null,
            currentColor: null,
            currentBg: null,
            currentTextSize: null,
            fragment: null,

            currentSpan: null,
            currentText: null,
            currentStyle: null,

            scrollLocked: true,
            pauseLocked: false,

            ignoreCustomDelays: false,

            rawMode: false,

            accuracy: 1,
            separateElements: false
        }
    }

    /**
     * Allows the user to use the given controls. If "all" is included, all controls are allowed except those in ExcludeControlFromAll.
     * @param  {...String} controls
     */
    allowControls(...controls) {
        for (const control of controls) {
            if (!this.AllControls.has(control)) {
                throw new SuperTypeError(`Invalid control: ${control}`);
            }

            this.allowedControls.add(control);
        }

        if(this.checkIfControlAllowed("selection")){
            let style = document.getElementById("supertype-selection-visibility");
            if(!style){
                style = document.createElement("style");
                style.id = "supertype-selection-visibility";
                style.textContent = "* { user-select: text !important; }";
                document.head.appendChild(style);
            } else {
                style.textContent = "* { user-select: text !important; }";
            }
        } else {
            const existingStyle = document.getElementById("supertype-selection-visibility");
            if(existingStyle) existingStyle.remove();
        }
    }

    /**
     * Checks if a control is allowed, taking into account the "all" control and exclusions.
     * @param {String} control
     * @returns {Boolean}
     */ 
    checkIfControlAllowed(control) {
        if (!this.AllControls.has(control)) {
            throw new SuperTypeError(`Invalid control: ${control}`);
        }

        return this.allowedControls.has(control) ||
            (this.allowedControls.has("all") && !SuperType.ExcludeControlFromAll.has(control));
    }

    /**
     * Checks if the typewriter is currently paused.
     * @returns {Boolean}
     */
    paused(){
        return this.state.paused;
    }

    /**
     * Locks pause state, prevents the user from pausing or unpausing.
     */
    lockPause(){
        this.state.pauseLocked = true;
    }

    /**
     * Unlocks pause state, allows the user to pause or unpause.
     */
    unlockPause(){
        this.state.pauseLocked = false;
    }

    /**
     * Pauses the typewriter, freezing the schedule and allowing the user to scroll.
     * @returns {void}
     */
    pause() {
        if(this.state.pauseLocked === true) return;
        this.state.pausedAt = performance.now();
        this.state.paused = true;
        this.state.scrollLocked = false;
        SuperType.dispatchEvent("typewriterPaused", this.id)
        SuperType.dispatchEvent("typewriterPauseStateChanged", this.id)
    }

    /**
     * Unpauses the typewriter, shifting the schedule forward by the amount of time it was paused.
     * @returns {void}
     */
    resume() {
        if(this.state.pauseLocked === true) return;
        const delta = performance.now() - this.state.pausedAt;
        this.state.nextTime += delta;   // shift the schedule forward
        this.state.paused = false;
        this.state.scrollLocked = true;
        this.scrollWindow(this.targetParent.scrollHeight);
        SuperType.dispatchEvent("typewriterResumed", this.id)
        SuperType.dispatchEvent("typewriterPauseStateChanged", this.id)
    }

    /**
     * begins rendering the given page, or "root" if no page is specified
     * @param {String} page page name
     * @returns {void}
     */
    openPage(page = "root") {
        if(this.header.previewMode === true) this.state.userInstantOverride = true;

        this.state.page = page;
        this.state.token = this.startIndex[page] ?? 0;
        this.state.paused = false;
        this.state.nextTime = performance.now();
        this.state.tagSpeedOverride = false;
        this.state.scrollCount = 0;

        this.clearLoops();

        this.state.charDelay = +(new Number(this.header.charDelay))
        this.state.newlineDelay = +(new Number(this.header.newlineDelay))

        this.state.currentColor = new String(this.header.textColor).toString();
        this.state.currentBg = new String(this.header.backgroundColor).toString();

        this.state.scrollLocked = true;
        this.state.pauseLocked = false;
        this.state.separateElements = false;

        this.resetSpanTextStyle();

        this.state.lineWidth = 0;
        this.state.inWord = false;

        this.fragment = null;

        this._renderFrame = requestAnimationFrame(this.render);
        if(this.startCount === 0){
            this._glitchFrame = requestAnimationFrame(this.glitchLoop);
            this._jitterFrame = requestAnimationFrame(this.jitterLoop);
            this._unscrambleFrame = requestAnimationFrame(this.unscrambleLoop);
        }
        this.startCount++;
    }

    start(){
        if(this.header == null) throw new SuperTypeError("No header");
        if(this.data == null) throw new SuperTypeError("No data");

        if(this.getResetTarget() !== null){
            const page = this.getResetTarget();
            this.removeResetTarget();
            this.openPage(page);
            return;
        }
        this.openPage();
    }

    /**
     * Runs extractBlock (see Tag) for every registered tag that defines
     * it, pulling matched `[name ...] ... [name end]` blocks out of the raw
     * body before tokenization happens (e.g. mixin definitions). Adding a
     * new tag that needs this requires touching nothing here - just define
     * an `extractBlock` static method on the Tag class.
     *
     * This is deliberately NOT built on String.replace(): replace() always
     * stringifies whatever its callback returns immediately, so an async
     * extractBlock would come back as the literal text "[object Promise]"
     * instead of being awaited. Scanning manually with exec() lets us await
     * each replacement before resuming the search on the updated body.
     *
     * @param {string} body
     * @returns {Promise<string>}
     */
    async runExtractBlockHooks(body) {
        for (const [name, TagClass] of SuperType.tags) {
            if (!Object.hasOwn(TagClass, "extractBlock")) continue;

            const argsPattern = TagClass.blockOpenArgsPattern ?? "[^\\]]*";
            const re = new RegExp(`\\[${name}(?:\\s+(${argsPattern}))?\\]([\\s\\S]*?)\\[${name}\\s+end\\]`, "g");

            let match;
            re.lastIndex = 0;

            while ((match = re.exec(body)) !== null) {
                const [fullMatch, rawArgsStr, content] = match;
                const rawArgs = SuperType.splitParts(rawArgsStr);

                const replacement = (await TagClass.extractBlock(rawArgs, content, { engine: this })) ?? "";

                body = body.slice(0, match.index) + replacement + body.slice(match.index + fullMatch.length);
                re.lastIndex = match.index + replacement.length;
            }
        }

        return body;
    }

    /**
     * Synchronous counterpart to runExtractBlockHooks(). Needed because
     * mixin expansion (@use, see UseTag) happens inside onTokenization,
     * which tokenize() calls synchronously - there's no way to await
     * there. Without this, block-form tags (e.g. [repeat N] ... [repeat
     * end]) that were left un-expanded inside a stored mixin body (mixin
     * definitions are captured as raw text and are NOT run through
     * runExtractBlockHooks at [mixin ...] definition time) would reach
     * tokenize() unexpanded and get misinterpreted as an inline tag call
     * instead of a block, causing bogus argument-type errors.
     *
     * Only usable for tags whose extractBlock() is synchronous. If a tag
     * with an async extractBlock() (e.g. @import) is encountered as a
     * block inside mixin content, this throws rather than silently
     * mishandling it - async extractBlock hooks aren't supported inside
     * mixins.
     *
     * @param {string} body
     * @returns {string}
     */
    runExtractBlockHooksSync(body) {
        for (const [name, TagClass] of SuperType.tags) {
            if (!Object.hasOwn(TagClass, "extractBlock")) continue;

            const argsPattern = TagClass.blockOpenArgsPattern ?? "[^\\]]*";
            const re = new RegExp(`\\[${name}(?:\\s+(${argsPattern}))?\\]([\\s\\S]*?)\\[${name}\\s+end\\]`, "g");

            let match;
            re.lastIndex = 0;

            while ((match = re.exec(body)) !== null) {
                const [fullMatch, rawArgsStr, content] = match;
                const rawArgs = SuperType.splitParts(rawArgsStr);

                const result = TagClass.extractBlock(rawArgs, content, { engine: this });

                const replacement = (result instanceof Promise) ? "[@noop]" : (result ?? "");

                body = body.slice(0, match.index) + replacement + body.slice(match.index + fullMatch.length);
                re.lastIndex = match.index + replacement.length;
            }
        }

        return body;
    }

    static copyTagsFromRegistrar(){
        SuperType.tags = new Map(TagRegistrar.tags);
    }

    /**
     * Runs beforeTokenization (see Tag) for every registered tag that
     * defines it. This fires once per tag class, immediately before
     * tokenize() is called over the (already block-extracted) body, and is
     * meant for one-time setup side effects rather than text rewriting.
     * Adding a new tag that needs this requires touching nothing here -
     * just define a `beforeTokenization` static method on the Tag class.
     *
     * @param {string} body
     * @returns {void}
     */
    runBeforeTokenizationHooks(body) {
        for (const [name, TagClass] of SuperType.tags) {
            if (!Object.hasOwn(TagClass, "beforeTokenization")) continue;

            TagClass.beforeTokenization({ engine: this, body });
        }
    }


    async #setup(){
        SuperType.copyTagsFromRegistrar();
        const start = this.data.indexOf("typewriter");
        const open = this.data.indexOf("{", start);

        let depth = 1;
        let i = open + 1;

        while (i < this.data.length && depth > 0) {
            if (this.data[i] === "{") depth++;
            else if (this.data[i] === "}") depth--;
            i++;
        }

        this._wheelHandler = (e) => {
            // allow the user to scroll
            if (this.state.scrollLocked) { e.preventDefault(); return; }

            this.targetParent.scrollBy({
                top: (e.shiftKey ? (13*4) : 13) * Math.sign(e.deltaY),
                behavior: "instant"
            });
        };

        this.targetParent.addEventListener("wheel", this._wheelHandler, {passive: true});

        if (depth !== 0) {
            throw new SuperTypeError("Invalid header");
        }

        const headerData = this.data.slice(start, i);
        let header = SuperType.parseHeader(headerData);

        if(header.parsed.typewriter === undefined){
            throw new SuperTypeError("Header parsing failed: Missing 'typewriter' block");
        }

        if(header.errors.length > 0) {
            console.error("Header parsing errors:", header.errors);
            throw new SuperTypeError(`Header parsing failed:\n${header.errors.map(e => e.message).join("\n")}`);
        }

        this.header = header.parsed.typewriter;

        this.body = this.data.slice(i).replace(/\r?\n/g, "\n");

        this.body = await this.runExtractBlockHooks(this.body);

        if(this.header.charDelay === undefined) throw new SuperTypeError("Missing charDelay in header");
        if(this.header.newlineDelay === undefined) throw new SuperTypeError("Missing newlineDelay in header");
        if(this.header.textColor === undefined) throw new SuperTypeError("Missing textColor in header");
        if(this.header.backgroundColor === undefined) throw new SuperTypeError("Missing backgroundColor in header");
        if(this.header.markdownStyling === undefined) this.header.markdownStyling = true;
        if(this.header.textSize === undefined) this.header.textSize = "inherit";

        if(this.header.customDelays === undefined) this.header.customDelays = {};
        if(this.header.instant === undefined) this.header.instant = false;

        // not implemented
        if(this.header.completionBar === undefined) this.header.completionBar = false;

        this.target.style.display = "inline-block";

        if (this.header.wordWrap) {
            this.target.style.width = `${this.header.wordWrap}ch`;
        } else {
            this.target.style.minWidth = "inherit";
        }
        if (this._containerWidth === null) {
            this._containerWidth = parseFloat(getComputedStyle(this.target).width);
        }

        if(this.header.markdownStyling == false) console.warn("Markdown styling is disabled. The characters *, /, -, and _ will not control character styling and the tags have to be used.")

        this.runBeforeTokenizationHooks(this.body);

        this.tokens = this.tokenize(this.body)

        let currentPage = "root";

        for(let i = 0; i < this.tokens.length; i++) {
            const token = this.tokens[i];

            const TagClass = token.type === "tag" ? SuperType.tags.get(token.name) : undefined;

            if (TagClass && Object.hasOwn(TagClass, "routeToPage")) {
                const routedValue = TagClass.routeToPage(this, token, i);

                if (routedValue != null) currentPage = routedValue;
                continue;
            }

            token.style = {
                "color": this.header.textColor,
                "bg": this.header.backgroundColor,
                "textSize": this.header.textSize,
                "bold": false,
                "italic": false,
                "underline": false,
                "strikethrough": false
            }

            this.pages[currentPage].push(token);
        }


        if(this.header.backToTop === true){
            this.insertPayload({
                onRender: (engine, token) => {
                    requestAnimationFrame(() => {
                        this.scrollTargetParent(0);
                    });
                }
            });
        }

        for(let page in this.pages) {
            let pageTokens = this.pages[page];
            let styleStack = {
                "bold": false,
                "italic": false,
                "underline": false,
                "strikethrough": false,
                "textSize": this.header.textSize,
            };

            for(let i = 0; i < pageTokens.length; i++) {
                const token = pageTokens[i];

                if(token.type === "style") {
                    if(token.value === "bold") styleStack.bold = !styleStack.bold;
                    if(token.value === "italic") styleStack.italic = !styleStack.italic;
                    if(token.value === "underline") styleStack.underline = !styleStack.underline;
                    if(token.value === "strikethrough") styleStack.strikethrough = !styleStack.strikethrough;
                    if(token.value === "textSize") styleStack.textSize = token.args[0].value;

                    // remove this token from the pageTokens array
                    pageTokens.splice(i, 1);
                    i--;
                }

                if(token.type === "character" || token.type === "tag") {
                    token.style = {
                        "bold": styleStack.bold,
                        "italic": styleStack.italic,
                        "underline": styleStack.underline,
                        "strikethrough": styleStack.strikethrough,
                        "textSize": styleStack.textSize
                    }
                }
            }
        }

        for (let page in this.pages) {
            const idx = this.pages[page].findIndex(t => t.type === "tag" && t.name === ForceStartTag.tagName);
            if(this.header.backToTop === true){
                this.insertPayloadToPage(page, {
                    onRender: (engine, token) => {
                        requestAnimationFrame(() => {
                            this.scrollTargetParent(0);
                        });
                    }
                });
            }
            if (idx !== -1) this.startIndex[page] = idx;
        }

        return this;
    }

    static objectToHeader(object){
        let headerString = "typewriter: {\n";

        function addOptionToHeader(key, value, isObject){
            let indent = 4;

            headerString += `${" ".repeat(indent)}${key}: `

            if(isObject != true) headerString += `${value}\n`
            else {
                headerString += "{\n"
                for(const [key, value2] of Object.entries(value)){
                    headerString += `${" ".repeat(indent * 2)}\"${key}\": ${value2}\n`
                }
                headerString += `${" ".repeat(indent)}}\n`
            }
        }

        function loopKeys(object2){
            for (const [key, value] of Object.entries(object2)) {

                addOptionToHeader(key, value, typeof value === "object");
            }
        }

        loopKeys(object);

        headerString += "}";

        return headerString;
    }

    /**
     * Loads a SuperType file from the given path, parses it, and prepares it for rendering.
     * @param {string} path - The path to the SuperType file to load.
     * @returns {Promise<SuperType>} - A promise that resolves to the SuperType instance after loading and parsing the file.
     */
    async load(path) { 
        this.fileName = path.split("/").pop().split(".")[0];
        this.data = (await this.fetch(path)).replaceAll(/\{\{#[\s\S]*?#\}\}/g, "");

        await this.#setup();
    }

    /**
     * 
     * @param {string} name 
     * @param {object} header 
     * @param {string} data 
     */
    async loadFromString(name, header, data){
        this.fileName = name.split(/\s+/).join("-");

        if(!this.fileName.endsWith(".st")) this.fileName += ".st"


        this.data = SuperType.objectToHeader(header) + "\n" + data;

        await this.#setup();
    }

    appendToTarget(element) {
        this.state.fragment.appendChild(element);
    }

    resetSpanTextStyle(){
        this.state.currentStyle = null;
        this.state.currentSpan = null;
        this.state.currentText = null;
        return;
    }

    /**
     * Inserts a token into the current page at the current token index.
     * @param {Object} token - The token to insert.
     */
    insertToken(token) {
        this.pages[this.state.page].splice(this.state.token, 0, token);
    }

    /**
     * Inserts a token into the specified page.
     * @param {string} page - The name of the page to insert the token into.
     * @param {Object} token - The token to insert.
     */
    insertTokenToPage(page, token) {
        if(this.pages[page] === undefined) throw new SuperTypeError(`Page ${page} does not exist`);
        this.pages[page].push(token);
    }

    /**
     * Inserts an array of tokens into the current page at the current token index.
     * @param {Array} tokenArray - The array of tokens to insert.
     */
    insertTokens(tokenArray){
        this.pages[this.state.page].splice(this.state.token, 0, ...tokenArray);
    }

    /**
     * Inserts an array of tokens into the specified page.
     * @param {string} page - The name of the page to insert the tokens into.
     * @param {Array} tokenArray - The array of tokens to insert.
     */
    insertTokensToPage(page, tokenArray){
        if(this.pages[page] === undefined) throw new SuperTypeError(`Page ${page} does not exist`);
        this.pages[page].push(...tokenArray);
    }
    
    /**
     * Inserts a payload into the current page at the current token index. The payload is wrapped in a token with type "tag" and name "!payload".
     * @param {Object} payload - The payload to insert.
     */
    insertPayload(payload){
        this.insertToken({
            type: "tag",
            name: "!payload",
            payload
        });
    }

    /**
     * Inserts a payload into the specified page. The payload is wrapped in a token with type "tag" and name "!payload".
     * @param {string} page - The name of the page to insert the payload into.
     * @param {Object} payload - The payload to insert.
     */
    insertPayloadToPage(page, payload){
        this.insertTokenToPage(page, {
            type: "tag",
            name: "!payload",
            payload
        });
    }

    render = (now) => {
        if (this.state.paused) {
            this._renderFrame = requestAnimationFrame(this.render);
            return;
        }

        const fragment = document.createDocumentFragment();
        this.state.fragment = fragment;

        let processed = 0;

        try {
            while (
                !this.state.paused && 
                now >= this.state.nextTime && (
                    processed < SuperType.MAX_CHARACTERS_PER_FRAME ||
                    (this.state.userInstantOverride || this.header.instant)
                )
            ) {
                const token = this.pages[this.state.page][this.state.token++];

                if (!token) {
                    this.state.scrollLocked = false;
                    this.state.pauseLocked = false;
                    this.pause();
                    this.state.pauseLocked = true;
                    break;
                }

                this.process(token);
                processed++;
            }
        } catch (err) {
            if(!(err instanceof SuperTypeError)) throw err;
            const token = this.pages[this.state.page][this.state.token - 1];
            console.error(
                this.formatTokenError(
                    err,
                    token,
                    this.state.token - 1
                )
            );
        } finally {
            if (fragment.childNodes.length) {
                this.target.appendChild(fragment);

                if (this.state.scrollCount > 0 && this.header.backToTop !== true) {
                    this.state.scrollCount--;

                    requestAnimationFrame(() => {
                        this.scrollTargetParent(this.targetParent.scrollHeight);
                    });
                }
            }
        }

        this._renderFrame = requestAnimationFrame(this.render);
    }

    addRenderTime(ms){
        if(this.state.userInstantOverride) return;
        if(this.header.instant) return;
        if (this.state.userSpeedOverride !== null) {
            ms = this.state.userSpeedOverride;
        }

        this.state.nextTime += ms;
    }

    currentCharDelay() {
        return this.header.charDelay;
    }

    createGlitch(style) {
        this.resetSpanTextStyle();

        this.renderCharacter(SuperType.randomCharacter(), style);

        this.state.glitches.push(this.state.currentText);

        this.resetSpanTextStyle();
    }

    createJitter(character, strength, style, sharedID = undefined) {
        this.resetSpanTextStyle();

        this.renderCharacter(character, style);

        let jitter = {
            textNode: this.state.currentText,
            strength
        }

        jitter.textNode.parentElement.style.display = "inline-block";

        if(sharedID !== undefined){
            if(JitterTag.jitters[sharedID] === undefined){
                JitterTag.jitters[sharedID] = [jitter];
            } else {
                JitterTag.jitters[sharedID].push(jitter);
            }

        } else {
            this.state.jitters.push(jitter);
        }

        this.resetSpanTextStyle();
    }

    scrollWindow(to){
        window.scrollTo({
            top: to,
            behavior: "instant"
        });
    }

    scrollTargetParent(to){
        this.targetParent.scrollTo({
            top: to,
            behavior: "instant"
        });
    }

    process(token) {
        if(token.type === "character") {
            this.renderToken(token);
            return;
        }

        const TagClass = SuperType.tags.get(token.name) ?? Tag;

        // tokens inserted by hand (e.g. payloads) may omit either array
        token.args = TagArgument.pad(token.args ?? [], TagClass.argAmount);
        token.specifics ??= [];

        const result = TagClass.onUse(this, token);

        if (result === false) return;

        TagClass.onRender(this, token);
    }

    fetchDelay(tokenValue){
        let delay = null;

        if(this.state.ignoreCustomDelays === true) delay = this.header.charDelay;
        else if(this.state.tagSpeedOverride === true) delay = this.header.charDelay;
        else delay = (this.header.customDelays[tokenValue] ?? this.header.charDelay);

        return delay;
    }

    renderToken(token) {
        if (this.state.inWord !== true && token.value !== " ") {
            this.maybeBreakBeforeWord(token);
        }
        this.state.inWord = token.value !== " ";

        let delay = this.fetchDelay(token.value);
        this.addRenderTime(delay);

        this.renderCharacter(token.value, token.style);
    }

    styleElement(element, style) {
        element.style.color = this.state.currentColor;
        element.style.backgroundColor = this.state.currentBg;
        element.style.fontWeight = style.bold ? "bold" : "normal";
        element.style.fontStyle = style.italic ? "italic" : "normal";
        const size = style.textSize;
        element.style.fontSize = typeof size === "number" ? `${size}px` : size ?? "";
        
        // Build text-decoration correctly
        const decorations = [];
        if (style.underline) decorations.push("underline");
        if (style.strikethrough) decorations.push("line-through");
        element.style.textDecoration = decorations.length > 0 ? decorations.join(" ") : "none";
    }

    renderCharacter(text, style) {
        if(this.state.accuracy < 1){
            for(let i = 0; i < text.length; i++){
                // get a random number between 0 and 1, and if it's greater than the accuracy, replace the character with a random character
                if(Math.random() > this.state.accuracy){
                    text = text.substring(0, i) + SuperType.randomCharacter() + text.substring(i + 1);
                }
            }
        }

        const sameStyle =
            this.state.currentStyle &&
            this.state.currentStyle.bold === style.bold &&
            this.state.currentStyle.italic === style.italic &&
            this.state.currentStyle.underline === style.underline &&
            this.state.currentStyle.strikethrough === style.strikethrough &&
            this.state.currentColor === this.state.currentStyle.color &&
            this.state.currentBg === this.state.currentStyle.bg &&
            style.textSize === this.state.currentStyle.textSize;

        if ((!sameStyle) || this.state.separateElements === true) {
            const span = document.createElement("span");

            this.styleElement(span, style);

            const textNode = document.createTextNode("");

            span.appendChild(textNode);

            this.state.fragment.appendChild(span);

            this.state.currentSpan = span;
            this.state.currentText = textNode;

            this.state.currentStyle = {
                bold: style.bold,
                italic: style.italic,
                underline: style.underline,
                strikethrough: style.strikethrough,
                color: this.state.currentColor,
                bg: this.state.currentBg,
                textSize: style.textSize
            };
        }

        this.state.currentText.appendData(text);

        if (this.header.wordWrap) {
            this.state.lineWidth += this.getMeasureCtx(style).measureText(text).width;
        }
    }

    renderRaw(html) {
        this.resetSpanTextStyle();
        if (html === "<br>") {
            this.state.fragment.appendChild(document.createElement("br"));
            this.state.lineWidth = 0;
            return;
        }

        if (html === "<br><br>") {
            this.state.fragment.appendChild(document.createElement("br"));
            this.state.fragment.appendChild(document.createElement("br"));
            this.state.lineWidth = 0;
            return;
        }

        const template = document.createElement("template");
        template.innerHTML = html;
        this.state.fragment.appendChild(template.content);
    }

    getMeasureCtx(style = {}) {
        if (!this._measureCtx) {
            this._measureCtx = document.createElement("canvas").getContext("2d");
        }

        if (!this._fontBase) {
            const cs = getComputedStyle(this.target);
            this._fontBase = { size: cs.fontSize, family: cs.fontFamily };
        }

        const weight = style.bold ? "bold" : "normal";
        const slant = style.italic ? "italic" : "normal";
        this._measureCtx.font = `${slant} ${weight} ${this._fontBase.size} ${this._fontBase.family}`;
        return this._measureCtx;
    }
    lookAheadWord(firstChar) {
        let word = firstChar;
        const tokens = this.pages[this.state.page];
        let idx = this.state.token;

        while (idx < tokens.length) {
            const t = tokens[idx];
            if (t.type === "tag" && t.name === "glitch") {
            word += "0".repeat(t.args[0].value);
                idx++;
                continue;
            }
            if (t.type !== "character" || t.value === " ") break;
            word += t.value;
            idx++;
        }
        return word;
    }

    maybeBreakBeforeWord(token) {
        if (!this.header.wordWrap) return;

        const word = this.lookAheadWord(token.value);
        const ctx = this.getMeasureCtx(token.style);
        const wordWidth = ctx.measureText(word).width;

        if (this._containerWidth === null) {
            this._containerWidth = this.target.getBoundingClientRect().width;
        }
        const containerWidth = this._containerWidth;

        if (this.state.lineWidth > 0 && this.state.lineWidth + wordWidth > containerWidth) {
            if (wordWidth <= containerWidth) {
                this.state.fragment.appendChild(document.createElement("br"));
                this.resetSpanTextStyle();
                this.state.lineWidth = 0;
            } else {
                this.state.lineWidth = containerWidth;
            }
        }
    }

    /** Splits raw tag text into whitespace-separated parts, keeping "quoted strings" whole. */
    static splitParts(text) {
        return (text ?? "").match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
    }

    /**
     * Reads the tag whose `[` is at index i.
     * @returns {{start: number, end: number, name: string, parts: string[]} | null}
     *   end is the index of the closing `]`; parts excludes the name.
     */
    readTag(body, i) {
        const end = this.findTagEnd(body, i);
        if (end === -1) return null;

        const parts = SuperType.splitParts(body.slice(i + 1, end).trim());
        const name = parts.shift();

        return { start: i, end, name, parts };
    }

    /**
     * Walks every tag in body from `from`, skipping backslash-escaped
     * characters. Stops at and returns the first non-undefined value the
     * visitor returns; null if it never returns one.
     */
    scanTags(body, from, visit) {
        let i = from;

        while (i < body.length) {
            if (body[i] === "\\") { i += 2; continue; }
            if (body[i] !== "[") { i++; continue; }

            const tag = this.readTag(body, i);
            if (tag === null) { i++; continue; }

            const result = visit(tag);
            if (result !== undefined) return result;

            i = tag.end + 1;
        }

        return null;
    }

    findTagEnd(body, openIndex) {
        let i = openIndex + 1;
        let inDoubleString = false;
        let inSingleString = false;

        while (i < body.length) {
            const ch = body[i];

            if (ch === "\\" && (inDoubleString || inSingleString) && i + 1 < body.length) {
                i += 2;
                continue;
            }

            if (ch === '"' && !inSingleString) {
                inDoubleString = !inDoubleString;
                i++;
                continue;
            }

            if (ch === "'" && !inDoubleString) {
                inSingleString = !inSingleString;
                i++;
                continue;
            }

            if (ch === "]" && !inDoubleString && !inSingleString) {
                return i;
            }

            i++;
        }

        return -1;
    }

    tokenize(body) {
        const queue = [];
        let i = 0;

        let inDoubleString = false;

        let tokenStart = 0;
        const push = (tok) => {
            tok.pos = tokenStart;
            queue.push(tok);
        };

        while (i < body.length) {
            tokenStart = i;

            // escaped characters
            if (body[i] === "\\" && this.state.rawMode === false) {
                if (i + 1 < body.length) {
                    push({
                        type: "character",
                        value: body[i + 1]
                    });

                    i += 2;
                    continue;
                }
            }

            // quote handling
            if (this.state.rawMode === false) {
                if (body[i] === '"') {
                    inDoubleString = !inDoubleString;
                    push({
                        type: "character",
                        value: '"'
                    });

                    i++;
                    continue;
                }
            }

            if (body[i] === "[" && !inDoubleString) {
                const tag = this.readTag(body, i);

                if (tag !== null) {
                    const { end, name, parts } = tag;

                    const isRawEnd = name === "raw" && parts.length === 1 && parts[0] === "end";

                    if (this.state.rawMode !== true || isRawEnd) {
                        const TagClass = SuperType.tags.get(name) ?? Tag;

                        const ctx = { engine: this, queue, body, index: i, skipTo: null };

                        try {
                            const result = TagClass.onTokenization(parts, ctx);

                            if (result !== false) {
                                push({ type: "tag", name, args: result.args, specifics: result.specifics });
                            }
                        } catch (err) {
                            if(!( err instanceof SuperTypeError)) console.error(err)
                            else console.error(
                                this.tokenizationError(
                                    err,
                                    { type: "tag", name, args: parts },
                                    queue.length
                                )
                            );
                        }

                        // a tag may have consumed text beyond its own brackets (wrapped @use)
                        i = Math.max(end + 1, ctx.skipTo ?? 0);
                        continue;
                    }
                }
            }
            if (body[i] === "\n") {
                if (this.state.rawMode) {
                    push({
                        type: "tag",
                        name: "newline",
                        args: [],
                        specifics: ["instant"]
                    });

                    i++;

                    // Preserve indentation in raw mode.
                    continue;
                }

                // Outside raw mode, discard indentation after a newline.
                i++;

                while (body[i] === " " || body[i] === "\t") {
                    i++;
                }

                continue;
            }

            if(body[i] === "*" && this.header.markdownStyling) {
                push({
                    type: this.state.rawMode ? "character" : "style",
                    value: this.state.rawMode ? "*" : "bold"
                });

                i++;
                continue;
            }

            if(body[i] === "_" && this.header.markdownStyling) {
                push({
                    type: this.state.rawMode ? "character" : "style",
                    value: this.state.rawMode ? "_" : "underline"
                });

                i++;
                continue;
            }

            if(body[i] === "-" && this.header.markdownStyling) {
                push({
                    type: this.state.rawMode ? "character" : "style",
                    value: this.state.rawMode ? "-" : "strikethrough"
                });

                i++;
                continue;
            }

            if(body[i] === "/" && this.header.markdownStyling) {
                push({
                    type: this.state.rawMode ? "character" : "style",
                    value: this.state.rawMode ? "/" : "italic"
                });

                i++;
                continue;
            }



            push({
                type: "character",
                value: body[i]
            });

            i++;
        }

        return queue;
    }

    clearTargetHTML(){
        this.target.innerHTML = "";
    }

    /**
     * Resolves a body character offset (as stashed on tokens by tokenize()
     * via `token.pos`) into a 1-indexed { line, column }.
     * @param {number} pos
     * @returns {{line: number, column: number} | null}
     */
    resolvePosition(pos) {
        if (typeof pos !== "number" || !this.body) return null;

        const before = this.body.slice(0, pos);
        const lines = before.split("\n");

        return {
            line: lines.length,
            column: lines[lines.length - 1].length + 1
        };
    }

    /**
     * Handles a tag that has an on/off state, calling the appropriate function based on its specific. With no specific, it calls ifOnFunction.
     * @param {{args: TagArgument[], specifics: string[]}} token
     * @param {Function} ifOnFunction - The function to call if the specific is "on" or absent.
     * @param {Function} ifOffFunction - The function to call if the specific is "off".
     * @returns {void}
     */
    tagIOHandle(token, ifOnFunction, ifOffFunction){
        if(token.type == "none") ifOnFunction();
        else if (Tag.readSpecific(token.specifics, "on", "off") === "off") ifOffFunction();
        else ifOnFunction();
    }

    /**
     * Builds a pretty, multi-line error report for a token that threw
     * during render()/process(), including its source line/column when
     * available.
     * @param {Error} err
     * @param {object | null} token
     * @param {number | null} tokenIndex
     * @returns {string}
     */
    formatTokenError(err, token, tokenIndex) {
        const pos = token ? this.resolvePosition(token.pos) : null;


        const lines = [
            "",
            "┌─ SuperType error ─────────────────────────────────",
            `│ ${err.message}`,
            `|`,
            `| File : ${this.fileName}.st`,
            `| Page : ${this.state.page}`,
            `| Tag  : ${token?.name ?? "unknown"}`
        ];

        if(pos){
            const sourceLine = this.body.split("\n")[pos.line - 1] ?? "";
            lines.push(
                `|`,
                `| Line : ${sourceLine}`,
            )
        }

        lines.push("└───────────────────────────────────────────────────");

        return lines.join("\n");
    }

    /**
     * @param {Error} err
     * @param {object | null} token
     * @param {number | null} tokenIndex
     * @returns {string}
     */
    tokenizationError(err, token, tokenIndex) {
        const pos = token ? this.resolvePosition(token.pos) : null;


        const lines = [
            "",
            "┌─ SuperType Tokenization error ────────────────────",
            `│ ${err.message}`,
            `|`,
            `| File : ${this.fileName}.st`,
            `| Page : ${this.state.page}`,
            `| Tag  : ${token.name ?? "unknown"}`
        ];

        if(pos){
            const sourceLine = this.body.split("\n")[pos.line - 1] ?? "";
            lines.push(
                `|`,
                `| Line : ${sourceLine}`,
            )
        }

        lines.push("└───────────────────────────────────────────────────");

        return lines.join("\n");
    }

    async fetch(path) {
        const response = await fetch(path);

        if (!response.ok) {
            throw new SuperTypeError(`Failed to fetch ${path}: ${response.status}`);
        }

        // if its not a .st file, throw error
        if (!path.endsWith(".st")) {
            throw new SuperTypeError(`Invalid file type: ${path}. Expected .st file`);
        }

        return await response.text();
    }
}

class Color {
    constructor(a, b, c) {
        if (b === undefined && c === undefined) {
            // Hex constructor
            this.hex = a;
        } else {
            // RGB constructor
            let r = parseInt(a).toString(16).padStart(2, "0");
            let g = parseInt(b).toString(16).padStart(2, "0");
            let bValue = parseInt(c).toString(16).padStart(2, "0");

            this.hex = `#${r}${g}${bValue}`;
        }
    }

    toString() {
        return this.hex;
    }
}