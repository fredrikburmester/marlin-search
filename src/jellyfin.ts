import axios from "axios";
import {
  JELLYFIN_URL,
  JELLYFIN_API_KEY,
  BATCH_SIZE,
  INDEX_NAME,
} from "./config";
import { logger } from "./logger";
import { client, ensureIndexExists, waitForSuccessfulTask } from "./meilisearch";

export const scrapeJellyfin = async (): Promise<{
  status: string;
  message: string;
}> => {
  const headers = {
    Authorization: `MediaBrowser Token="${JELLYFIN_API_KEY}"`,
  };
  const batchSize = BATCH_SIZE || 1000;
  const index = client.index(INDEX_NAME);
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
  const allowedTypes = new Set([
    "Movie",
    "Series",
    "Episode",
    "MusicArtist",
    "MusicAlbum",
    "Audio",
  ]);

  try {
    await ensureIndexExists(false);
    for (const type of allowedTypes) {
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
      const totalBatches = Math.ceil(totalItems / batchSize);
      logger.info(
        `Total ${type} items found: ${totalItems}. Fetching in ${totalBatches} batches of ${batchSize}...`
      );

      for (let batch = 0; batch < totalBatches; batch++) {
        const startIndex = batch * batchSize;
        logger.info(
          `Fetching batch ${
            batch + 1
          }/${totalBatches} of type ${type} starting at index ${startIndex}...`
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

        logger.info(
          `Batch ${
            batch + 1
          }/${totalBatches} of type ${type} fetched successfully.`
        );
        const batchItems = response.data.Items || [];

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

        if (filteredItems.length > 0) {
          pendingTasks.push(await index.addDocuments(filteredItems));
          if (pendingTasks.length >= 8) {
            await waitForPendingTasks();
          }
        }
      }

      logger.info(`Finished fetching all batches for type ${type}.`);
    }

    await waitForPendingTasks();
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
