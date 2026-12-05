import { Express, Request, Response } from "express";
import { authenticateSearch, authenticateToken } from "./middleware";
import { indexedItemTypes, scrapeJellyfin } from "./jellyfin";
import { client, waitForSuccessfulTask } from "./meilisearch";
import { INDEX_NAME } from "./config";
import { logger } from "./logger";
import { startIndexJob } from "./index-job";

const indexBusy = (res: Response) =>
  res.status(409).json({ status: "error", message: "An index job is already running." });

export const setupRoutes = (app: Express) => {
  app.get("/up", async (req: Request, res: Response) => {
    res.sendStatus(200);
  });

  app.get("/search", authenticateSearch, async (req: Request, res: Response) => {
    const query = req.query.q;
    const requestedTypes = req.query.includeItemTypes;

    if (typeof query !== "string" || !query.trim()) {
      return res.status(400).json({ error: "q must be a nonblank string" });
    }

    const itemTypes = [requestedTypes ?? []].flat();
    if (!itemTypes.every((type): type is string => typeof type === "string" && /^[A-Za-z]+$/.test(type))) {
      return res.status(400).json({ error: "includeItemTypes must contain Jellyfin item type names" });
    }

    const includeItemTypes = itemTypes.filter((type) => indexedItemTypes.has(type));
    if (itemTypes.length > 0 && includeItemTypes.length === 0) {
      return res.json({ ids: [] });
    }

    const filterQuery =
      includeItemTypes.length > 0
        ? includeItemTypes.map((type) => `Type = '${type}'`).join(" OR ")
        : "";

    try {
      const index = client.index(INDEX_NAME);
      const searchResults = await index.search(
        query,
        filterQuery ? { filter: filterQuery } : {}
      );
      const ids = searchResults.hits.map((hit: any) => hit.Id);
      res.json({ ids });
    } catch (error: any) {
      logger.error(`MeiliSearch error during search: ${error.message}`);
      res.status(500).json({ error: "An error occurred during the search" });
    }
  });

  app.post(
    "/create-index",
    authenticateToken,
    (req: Request, res: Response) => {
      const startTime = Date.now();
      const job = startIndexJob(scrapeJellyfin);
      if (!job) {
        return indexBusy(res);
      }

      res.status(200).json({
        status: "job started",
        message: "Scraping job is running in the background.",
      });

      job.then(({ status, message }) => {
        const elapsedTime = (Date.now() - startTime) / 1000;
        logger.info(`Scrape completed in ${elapsedTime.toFixed(2)} seconds`);

        if (status !== "success") {
          logger.error(`Scraping failed: ${message}`);
        }
      }).catch((error) => {
        logger.error(`Unexpected error in background job: ${error.message}`);
      });
    }
  );

  app.post(
    "/clear-index",
    authenticateToken,
    async (req: Request, res: Response) => {
      const job = startIndexJob(async () => {
        const index = client.index(INDEX_NAME);
        await waitForSuccessfulTask(await index.deleteAllDocuments());
      });
      if (!job) {
        return indexBusy(res);
      }

      try {
        await job;
        logger.info("Index cleared successfully.");
        res
          .status(200)
          .json({ status: "success", message: "Index cleared successfully." });
      } catch (error: any) {
        logger.error(`Failed to clear index: ${error.message}`);
        res.status(500).json({
          status: "error",
          message: `Failed to clear index: ${error.message}`,
        });
      }
    }
  );

  app.delete(
    "/delete-index",
    authenticateToken,
    async (req: Request, res: Response) => {
      const job = startIndexJob(async () => {
        await waitForSuccessfulTask(await client.deleteIndex(INDEX_NAME));
      });
      if (!job) {
        return indexBusy(res);
      }

      try {
        await job;
        logger.info(`Index \`${INDEX_NAME}\` deleted successfully.`);
        res.status(200).json({
          status: "success",
          message: `Index \`${INDEX_NAME}\` deleted successfully.`,
        });
      } catch (e: any) {
        logger.error(`Failed to delete index: ${e.message}`);
        res.status(500).json({
          status: "error",
          message: `Failed to delete index: ${e.message}`,
        });
      }
    }
  );
};
