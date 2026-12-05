import express from "express";
import { PORT } from "./config";
import { logger } from "./logger";
import { ensureIndexExists } from "./meilisearch";
import { scrapeJellyfin } from "./jellyfin";
import { setupRoutes } from "./routes";
import { SCRAPE_INTERVAL_MINUTES } from "./config";
import { startIndexJob } from "./index-job";

const app = express();
app.use(express.json());

setupRoutes(app);

const start = async () => {
  await ensureIndexExists();
  app.listen(PORT, () => logger.info(`Express app running on port ${PORT}`));

  // Schedule the scraping job
  const scrapeIntervalMs = SCRAPE_INTERVAL_MINUTES * 60 * 1000;

  setInterval(async () => {
    const job = startIndexJob(scrapeJellyfin);
    if (!job) {
      logger.info("Skipping scheduled scrape because an index job is running.");
      return;
    }

    logger.info("Scheduled scrape job started.");
    const startTime = Date.now();
    const { status, message } = await job;
    const elapsedTime = (Date.now() - startTime) / 1000;
    logger.info(
      `Scheduled scrape completed in ${elapsedTime.toFixed(2)} seconds`
    );

    if (status !== "success") {
      logger.error(`Scheduled scraping failed: ${message}`);
    }
  }, scrapeIntervalMs);
};

start().catch((err) => {
  logger.error(`Error during index setup: ${err.message}`);
  process.exit(1);
});
