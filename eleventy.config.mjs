import MarkdownIt from "markdown-it";
import markdownItKaTeX from "@traptitech/markdown-it-katex";
import markdownItAttrs from "markdown-it-attrs";
import markdownItFootnote from "markdown-it-footnote";

import {
  dateToRfc3339,
  dateToRfc822,
  getNewestCollectionItemDate,
  rssPlugin,
} from "@11ty/eleventy-plugin-rss";
import pluginRev from "eleventy-plugin-rev";
import eleventyImage, { generateHTML } from "@11ty/eleventy-img";
import eleventySass from "eleventy-sass";
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";

import { minify } from "html-minifier";
import postcss from "postcss";
import cssnano from "cssnano";

import { icon, library, toHtml } from "@fortawesome/fontawesome-svg-core";
import { fab } from "@fortawesome/free-brands-svg-icons";
import { fas } from "@fortawesome/free-solid-svg-icons";

const mdOptions = {
  html: true,
  typographer: true,
};

const markdownIt = new MarkdownIt(mdOptions);

const dateFormatter = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "long",
  day: "2-digit",
});

const htmlMinifierOptions = {
  useShortDoctype: true,
  removeComments: true,
  collapseWhitespace: true,
  conservativeCollapse: true,
  decodeEntities: true,
  minifyJS: true,
};

library.add(fab, fas);

export const config = {
  dir: {
    input: "./src",
    output: "./dist",
    includes: "_includes",
    layouts: "_layouts",
  },
};

export default function (eleventyConfig) {
  // Set passthrough folders
  eleventyConfig.addPassthroughCopy({ static: "assets/static" });
  eleventyConfig.addPassthroughCopy("src/assets/pdfs");

  // Keep PDFs discoverable for the sitemap without reading or rendering them.
  eleventyConfig.addTemplateFormats("pdf");
  eleventyConfig.addExtension("pdf", {
    read: false,
    outputFileExtension: "pdf",
    compile: () => () => undefined,
  });

  // Enable RSS plugin
  eleventyConfig.addPlugin(rssPlugin);

  // Enable asset revisioning plugin
  eleventyConfig.addPlugin(pluginRev);

  // Compile SASS
  eleventyConfig.addPlugin(eleventySass, {
    sass: {
      style: "expanded",
      sourceMap: false,
      includes: "_includes/sass",
    },
    postcss: postcss([cssnano]),
    rev: true,
  });

  // Syntax highlighting
  eleventyConfig.addPlugin(syntaxHighlight);

  // Minify HTML and add table wrappers
  eleventyConfig.addTransform("htmlpost", async function (content) {
    if (this.page.outputPath && this.page.outputPath.endsWith(".html")) {
      // Add table wrappers
      content = content.replaceAll(
        /<table([^>]*)>/g,
        '<div class="table-wrapper"><table$1>'
      );
      content = content.replaceAll("</table>", "</table></div>");

      // Minify HTML
      return minify(content, htmlMinifierOptions);
    }

    return content;
  });

  // Add a filter and a tag to parse content as Markdown in Liquid files
  eleventyConfig.addFilter("markdownify", markdown);
  eleventyConfig.addPairedShortcode("markdown", (content) =>
    markdown(content, false)
  );

  // Add a Liquid filter to format a date and wrap it in a <time> element
  eleventyConfig.addFilter("time", time);

  // Simplify a collection so that it resembles jekyll or other data
  eleventyConfig.addFilter("flatten_pages", flattenPages);

  // Add a Liquid filter to convert paper data to bibTeX string
  eleventyConfig.addFilter("bibtex", bibTeX);

  // Reproduce some Liquid filters, sometimes loosely
  eleventyConfig.addFilter("date_to_xmlschema", dateToXmlSchema);
  eleventyConfig.addFilter("cgi_escape", cgiEscape);
  eleventyConfig.addFilter("number_of_words", numberOfWords);
  eleventyConfig.addFilter("sort_by", sortBy);
  eleventyConfig.addFilter("where", where);
  eleventyConfig.addFilter("where_not", whereNot);

  // Image library liquid filter
  eleventyConfig.addAsyncShortcode("image", imageShortcode);
  eleventyConfig.addAsyncFilter("jpeg_width", jpegWidth);

  // RSS feed liquid filters
  eleventyConfig.addLiquidFilter("date_to_rfc3339", dateToRfc3339);
  eleventyConfig.addLiquidFilter("date_to_rfc822", dateToRfc822);
  eleventyConfig.addLiquidFilter(
    "get_newest_collection_item_date",
    getNewestCollectionItemDate
  );

  // Font Awesome single icon shortcode
  eleventyConfig.addShortcode("fontawesome_icon", (prefix, iconName) => {
    return icon({ prefix, iconName }).html[0];
  });

  // Font Awesome filter for generating a sprite sheet
  eleventyConfig.addFilter("fontawesome_sprites", (iconList) => {
    // Get the first icon in the list
    iconList = iconList.slice(0); // Make a copy of the list
    const firstIcon = iconList.shift();
    const spritesAbstract = icon(firstIcon, {
      symbol: `icon-${firstIcon.iconName}`,
    }).abstract;

    // Add the rest of the icons (shifted list no longer has first icon)
    iconList.forEach((subIcon) => {
      const iconAbstract = icon(subIcon, {
        symbol: `icon-${subIcon.iconName}`,
      }).abstract;
      // We inject the "children" into the svg tag of the first icon
      spritesAbstract[0].children.push(...iconAbstract[0].children);
    });

    return toHtml(spritesAbstract[0]);
  });

  // Add collections
  eleventyConfig.addCollection("posts", (collection) => {
    return collection.getFilteredByGlob("src/_posts/*.md");
  });

  eleventyConfig.addCollection("papers", (collection) => {
    return collection.getFilteredByGlob("src/_papers/*.md");
  });

  eleventyConfig.addCollection("pdfs", (collection) => {
    return collection.getFilteredByGlob("src/assets/pdfs/**/*.pdf");
  });

  // Enable markdown KaTeX plugin and set options
  eleventyConfig.amendLibrary("md", (mdLib) => {
    mdLib.set(mdOptions);
    mdLib.use(markdownItKaTeX, {
      trust: true,
      strict: false,
      macros: {
        "\\eqnum": "\\htmlId{eqn-#1}{\\rule{0pt}{1em}} \\tag{#1}",
      },
    });
    mdLib.use(markdownItAttrs);
    mdLib.use(markdownItFootnote);
  });
}

function markdown(content, inline = false) {
  const html = markdownIt.render(content);

  return inline ? html.replace("<p>", "").replace("</p>", "") : html;
}

async function imageShortcode(src, alt, width = "auto") {
  const extension = src.split(".").pop();
  const outputFormats = (() => {
    switch (extension) {
      case "svg":
        return ["svg", "png"];
      case "png":
        return ["png", "jpeg"];
      default:
        return ["jpeg"];
    }
  })();

  let metadata = await eleventyImage(src, {
    widths: [width],
    formats: outputFormats,
    svgAllowUpscale: true,
    svgShortCircuit: false,
    urlPath: "/assets/images/",
    outputDir: "./dist/assets/images/",
  });

  let imageAttributes = {
    alt: alt,
    loading: "lazy",
    decoding: "async",
  };

  // You bet we throw an error on missing alt in `imageAttributes` (alt="" works okay)
  return generateHTML(metadata, imageAttributes);
}

async function jpegWidth(src, width = "auto") {
  const widths = width.length > 1 ? width : [width];
  let metadata = await eleventyImage(src, {
    widths: widths,
    formats: ["avif", "jpeg"],
    urlPath: "/assets/images/",
    outputDir: "./dist/assets/images/",
  });
  // relevant metadata is url, srcset
  const result = [...metadata.avif, ...metadata.jpeg];
  return result.length > 1 ? result : result[0];
}

function numberOfWords(content) {
  return content.split(/\s+/g).length;
}

function flattenPages(array) {
  if (array) {
    return array.map((item) => {
      return { ...item.data, ...item.page, content: item.content };
    });
  } else {
    return undefined;
  }
}

// Define a function to use for filtering and reverse filtering
function filterWhere(item, key, value) {
  const data = item && item.data && key !== 'url' ? item.data : item;
  return typeof value === "undefined" ? key in data : data[key] === value;
}
function where(array, key, value) {
  return array.filter((item) => {
    return filterWhere(item, key, value);
  });
}
function whereNot(array, key, value) {
  return array.filter((item) => {
    return !filterWhere(item, key, value);
  });
}

function sortBy(array, key) {
  return array
    .slice(0)
    .sort((a, b) =>
      a[key].toLowerCase() < b[key].toLowerCase()
        ? -1
        : a[key].toLowerCase() > b[key].toLowerCase()
          ? 1
          : 0
    );
}

function cgiEscape(value) {
  const escapedString = encodeURIComponent(value);
  return escapedString.replaceAll("%20", "+");
}

function dateToXmlSchema(value) {
  return new Date(value).toISOString();
}

function dateToString(value) {
  const date = new Date(value);
  const parts = dateFormatter.formatToParts(date);
  const month = parts[0].value;
  const day = Number(parts[2].value);
  const year = parts[4].value;
  const suffix = ["st", "nd", "rd"][day - 1] || "th";

  return month + " " + day + suffix + ", " + year;
}

function time(value) {
  return `<time datetime="${dateToXmlSchema(value)}">${dateToString(
    value
  )}</time>`;
}

// Create a function to generate a bibTeX entry for a paper
function bibTeX(collectionItem) {
  const paperData = collectionItem.data;

  // Create an array of lines for the bibTeX entry
  const bibTeXArray = [];

  // Title
  bibTeXArray.push(`title     = "${paperData.title}"`);

  // Authors
  const authorString = paperData.authors
    .map((author) => author.name)
    .join(" and ");
  bibTeXArray.push(`author    = "${authorString}"`);

  // Journal
  if (paperData.journal && !paperData.rnr) {
    bibTeXArray.push(`journal   = "${paperData.journal}"`);
  } else {
    bibTeXArray.push(`journal   = "Working Paper"`);
  }

  // Volume
  if (paperData.volume) {
    bibTeXArray.push(`volume    = "${paperData.volume}"`);
  }

  // Number
  if (paperData.number) {
    bibTeXArray.push(`number    = "${paperData.number}"`);
  }

  // Pages
  if (paperData.pages) {
    bibTeXArray.push(
      `pages     = "${paperData.pages[0]}--${paperData.pages[1]}"`
    );
  }

  // Year (use date if year is not specified)
  const paperYear = paperData.year
    ? paperData.year
    : collectionItem.date.getFullYear();
  bibTeXArray.push(`year      = "${paperYear}"`);

  // Publisher
  if (paperData.pub) {
    bibTeXArray.push(`publisher = "${paperData.pub}"`);
  }

  return `@article{mwt${paperYear}${paperData.id_key
    ? paperData.id_key
    : collectionItem.fileSlug.split("-").pop()
    },
  ${bibTeXArray.join(",\n  ")}
}`;
}
