import Client from "meilisearch";
import { MEILISEARCH_URL, MEILISEARCH_API_KEY, INDEX_NAME } from "./config";
import { logger } from "./logger";

export const client = new Client({
  host: MEILISEARCH_URL!,
  apiKey: MEILISEARCH_API_KEY,
});

export async function waitForSuccessfulTask({ taskUid }: { taskUid: number }) {
  const task = await client.waitForTask(taskUid, {
    timeOutMs: 30 * 60 * 1000,
    intervalMs: 1000,
  });
  if (task.status !== "succeeded") {
    throw new Error(
      `Meilisearch task ${taskUid} ${task.status}: ${task.error?.message ?? "No error details"}`
    );
  }
}

export const ensureIndexExists = async (updateExistingSettings = true) => {
  try {
    await client.getIndex(INDEX_NAME);
    if (!updateExistingSettings) {
      return;
    }
    logger.info(`Index \`${INDEX_NAME}\` already exists.`);
  } catch (e: any) {
    if (e.code === "index_not_found") {
      try {
        await waitForSuccessfulTask(
          await client.createIndex(INDEX_NAME, { primaryKey: "Id" })
        );
        logger.info(`Index \`${INDEX_NAME}\` created successfully.`);
      } catch (createError: any) {
        logger.error(`Failed to create index: ${createError.message}`);
        throw createError;
      }
    } else {
      logger.error(`Unexpected error when getting index: ${e.message}`);
      throw e;
    }
  }

  try {
    const index = client.index(INDEX_NAME);

    await waitForSuccessfulTask(await index.updateFilterableAttributes([
      "Type",
      "MediaType",
      "IsFolder",
      "Container",
      "OfficialRating",
    ]));
    logger.info("Updated filterable attributes.");

    await waitForSuccessfulTask(await index.updateSortableAttributes([
      "Name",
      "ProductionYear",
      "CriticRating",
      "RunTimeTicks",
    ]));
    logger.info("Updated sortable attributes.");
  } catch (e: any) {
    logger.error(`Failed to update attributes: ${e.message}`);
    throw e;
  }
};
