import * as dotenv from "dotenv";

dotenv.config();

function checkEnvVariable(
  variableName: string,
  required: boolean = true
): string {
  const value = process.env[variableName];
  if (required && (!value || value.trim() === "")) {
    console.error(`Environment variable ${variableName} is missing or empty.`);
    process.exit(1); // Exit the process with a failure code
  }
  return value!;
}

function checkEnvVariableAsInt(
  variableName: string,
  defaultValue: number,
  maxValue = Number.MAX_SAFE_INTEGER
): number {
  const rawValue = process.env[variableName]?.trim() || String(defaultValue);
  const value = Number(rawValue);
  if (!/^\d+$/.test(rawValue) || !Number.isSafeInteger(value) || value < 1 || value > maxValue) {
    console.error(
      `Environment variable ${variableName} must be an integer from 1 to ${maxValue}.`
    );
    process.exit(1); // Exit the process with a failure code
  }
  return value;
}

export const JELLYFIN_URL = checkEnvVariable("JELLYFIN_URL");
export const JELLYFIN_API_KEY = checkEnvVariable("JELLYFIN_API_KEY");
export const MEILISEARCH_URL = checkEnvVariable("MEILISEARCH_URL");
export const MEILISEARCH_API_KEY = checkEnvVariable("MEILISEARCH_API_KEY");
export const EXPRESS_AUTH_TOKEN = checkEnvVariable("EXPRESS_AUTH_TOKEN", false);
export const SEARCH_AUTH_TOKEN = process.env.SEARCH_AUTH_TOKEN?.trim();
export const BATCH_SIZE = checkEnvVariableAsInt("BATCH_SIZE", 1000);
export const SCRAPE_INTERVAL_MINUTES = checkEnvVariableAsInt(
  "SCRAPE_INTERVAL_MINUTES",
  60,
  Math.floor(2_147_483_647 / 60_000)
);
export const PORT = checkEnvVariableAsInt("PORT", 5000, 65_535);
export const INDEX_NAME =
  checkEnvVariable("INDEX_NAME", false) || "jellyfin_items";
