import express, { type Express } from "express";
import cors from "cors";
import router from "./routes";
import { cleanupExpiredPhotosAfterApiResponse } from "./lib/reminders";

const app: Express = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", (_req, res, next) => {
  res.once("finish", () => {
    if (res.statusCode < 400) cleanupExpiredPhotosAfterApiResponse();
  });
  next();
});

app.use("/api", router);

export default app;
