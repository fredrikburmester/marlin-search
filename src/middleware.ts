import { timingSafeEqual } from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { EXPRESS_AUTH_TOKEN, SEARCH_AUTH_TOKEN } from "./config";

const searchToken = SEARCH_AUTH_TOKEN ? Buffer.from(SEARCH_AUTH_TOKEN) : undefined;

export const authenticateSearch = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!searchToken) {
    return next();
  }

  res.set("Cache-Control", "private, no-store");
  const provided = Buffer.from(req.get("X-Marlin-Search-Token") ?? "");
  if (provided.length !== searchToken.length || !timingSafeEqual(provided, searchToken)) {
    return res.status(403).json({ error: "Forbidden: Invalid search token" });
  }

  next();
};

export const authenticateToken = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const token = req.headers["authorization"];

  if (EXPRESS_AUTH_TOKEN?.trim() && token === EXPRESS_AUTH_TOKEN) {
    next();
  } else {
    res
      .status(403)
      .json({ status: "error", message: "Forbidden: Invalid token" });
  }
};
