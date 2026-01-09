import { Hono } from "hono";
import { logger } from "hono/logger";

type Bindings = {
  REPO_OWNER: string;
  REPO_NAME: string;
  GITHUB_TOKEN: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use(logger());

// Helper: Create a URL-friendly slug from title
const slugify = (text: string) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]+/g, "")
    .replace(/--+/g, "-");
};

// Helper: Clean text for metadata (removes newlines and escapes quotes)
const cleanForMeta = (text: string) => {
  return text
    .replace(/[\n\r]+/g, " ") // Replace newlines with spaces
    .replace(/\s+/g, " ") // Collapse multiple spaces
    .replace(/"/g, '\\"') // Escape double quotes
    .trim();
};

app.get("/", (c) => c.text("Hono Webhook is running!"));

app.post("/webhook", async (c) => {
  try {
    const body = await c.req.json();

    // Extracting data from your specific webhook structure
    const { title, markdown, publishedAt } = body.data;

    // 1. Prepare Metadata fields
    const formattedDate = new Date(publishedAt).toISOString().split("T")[0];
    const safeTitle = cleanForMeta(title);

    // Create excerpt: remove markdown chars, remove newlines, take first 150 chars
    const excerptRaw = markdown.replace(/[#*`]/g, "");
    const safeExcerpt = cleanForMeta(excerptRaw).slice(0, 150) + "...";

    // 2. Construct MDX Content
    const mdxContent = `export const metadata = {
  title: "${safeTitle}",
  date: "${formattedDate}",
  excerpt: "${safeExcerpt}",
};

${markdown}`;

    // 3. Prepare GitHub API request
    const slug = slugify(title);
    const filePath = `app/blogs/${slug}/page.mdx`;

    // Base64 encoding that supports UTF-8 characters
    const contentBase64 = btoa(unescape(encodeURIComponent(mdxContent)));

    const url = `https://api.github.com/repos/${c.env.REPO_OWNER}/${c.env.REPO_NAME}/contents/${filePath}`;

    const response = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${c.env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "Hono-Cloudflare-Worker",
      },
      body: JSON.stringify({
        message: `cms: publish blog ${title}`,
        content: contentBase64,
        branch: "main",
      }),
    });

    const result: any = await response.json();

    if (!response.ok) {
      console.error("GitHub API Error:", result);
      return c.json({ error: "GitHub Sync Failed", details: result.message });
    }

    return c.json({
      success: true,
      path: filePath,
      url: `https://github.com/${c.env.REPO_OWNER}/${c.env.REPO_NAME}/blob/main/${filePath}`,
    });
  } catch (error: any) {
    console.error("Webhook Error:", error.message);
    return c.json(
      { error: "Internal Server Error", message: error.message },
      500
    );
  }
});

export default app;
