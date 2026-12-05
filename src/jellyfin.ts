import axios from "axios";
import {
  JELLYFIN_URL,
  JELLYFIN_API_KEY,
  BATCH_SIZE,
  INDEX_NAME,
} from "./config";
import { logger } from "./logger";
import { client, ensureIndexExists, waitForSuccessfulTask } from "./meilisearch";

export const indexedItemTypes: ReadonlySet<string> = new Set([
  "Movie",
  "Series",
  "Episode",
  "MusicArtist",
  "MusicAlbum",
  "Audio",
]);

export const scrapeJellyfin = async (): Promise<{
  status: string;
  message: string;
}> => {
  const headers = {
    Authorization: `MediaBrowser Token="${JELLYFIN_API_KEY}"`,
  };
  const batchSize = BATCH_SIZE || 1000;
  const index = client.index(INDEX_NAME);
  const seenIds = new Set<string>();
  const pendingTasks: { taskUid: number }[] = [];
  const waitForPendingTasks = async () => {
    const tasks = await Promise.allSettled(
      pendingTasks.splice(0).map(waitForSuccessfulTask)
    );
    const failure = tasks.find((task) => task.status === "rejected");
    if (failure?.status === "rejected") {
      throw failure.reason;
    }
  };

  try {
    await ensureIndexExists(false);
    for (const type of indexedItemTypes) {
      logger.info(`Fetching items of type ${type} from Jellyfin...`);

      const totalItemsResponse = await axios.get(`${JELLYFIN_URL}/Items`, {
        params: {
          Recursive: true,
          StartIndex: 0,
          Limit: 1,
          IncludeItemTypes: type,
        },
        headers,
        timeout: 30000,
      });

      const totalItems = totalItemsResponse.data.TotalRecordCount;
      if (!Number.isSafeInteger(totalItems) || totalItems < 0) {
        throw new Error(`Invalid Jellyfin item count for ${type}`);
      }
      const totalBatches = Math.ceil(totalItems / batchSize);
      logger.info(
        `Total ${type} items found: ${totalItems}. Fetching in ${totalBatches} batches of ${batchSize}...`
      );

      for (let startIndex = 0; startIndex < totalItems;) {
        logger.info(
          `Fetching ${type} items starting at index ${startIndex}...`
        );

        const response = await axios.get(`${JELLYFIN_URL}/Items`, {
          params: {
            Recursive: true,
            StartIndex: startIndex,
            Limit: batchSize,
            IncludeItemTypes: type,
            fields:
              "Id,Name,Type,MediaType,IsFolder,Container,ProductionYear,OriginalTitle,Overview,CriticRating,OfficialRating,Genres,Studios,People,Taglines,RunTimeTicks",
          },
          headers,
          timeout: 30000,
        });

        const batchItems = response.data.Items;
        if (
          response.data.TotalRecordCount !== totalItems ||
          !Array.isArray(batchItems) ||
          batchItems.length === 0 ||
          batchItems.length > Math.min(batchSize, totalItems - startIndex)
        ) {
          throw new Error(`Jellyfin returned an inconsistent page for ${type} at ${startIndex}`);
        }

        for (const { Id } of batchItems) {
          if (typeof Id !== "string" || !Id || seenIds.has(Id)) {
            throw new Error(`Jellyfin returned a missing or duplicate item ID for ${type}`);
          }
          seenIds.add(Id);
        }

        const filteredItems = batchItems.map((item: any) => ({
          Id: item.Id,
          Name: item.Name,
          Type: item.Type,
          MediaType: item.MediaType,
          IsFolder: item.IsFolder,
          Container: item.Container,
          ProductionYear: item.ProductionYear,
          OriginalTitle: item.OriginalTitle,
          Overview: item.Overview,
          CriticRating: item.CriticRating,
          OfficialRating: item.OfficialRating,
          Genres: item.Genres,
          Studios: item.Studios,
          People: item.People,
          Taglines: item.Taglines,
          RunTimeTicks: item.RunTimeTicks,
        }));

        pendingTasks.push(await index.addDocuments(filteredItems));
        if (pendingTasks.length >= 8) {
          await waitForPendingTasks();
        }
        startIndex += batchItems.length;
      }

      logger.info(`Finished fetching all batches for type ${type}.`);
    }

    await waitForPendingTasks();
    const staleIds: string[] = [];
    for (let offset = 0; ;) {
      const { results, total } = await index.getDocuments<{ Id: string }>({
        fields: ["Id"],
        offset,
        limit: batchSize,
      });
      for (const { Id } of results) {
        if (!seenIds.has(Id)) {
          staleIds.push(Id);
        }
      }
      offset += results.length;
      if (offset >= total) {
        break;
      }
      if (results.length === 0) {
        throw new Error("Meilisearch returned an incomplete document list");
      }
    }

    for (let offset = 0; offset < staleIds.length; offset += batchSize) {
      await waitForSuccessfulTask(
        await index.deleteDocuments(staleIds.slice(offset, offset + batchSize))
      );
    }
    logger.info(`Removed ${staleIds.length} stale documents from Meilisearch.`);
    return {
      status: "success",
      message: `All items have been added to MeiliSearch.`,
    };
  } catch (error: any) {
    await waitForPendingTasks().catch((taskError) => {
      logger.error(`Meilisearch task failed during scrape cleanup: ${taskError.message}`);
    });
    logger.error(`Error occurred: ${error.message}`);
    return {
      status: "error",
      message: `Error occurred: ${error.message}`,
    };
  }
};
