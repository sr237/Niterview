import "dotenv/config";
import cors from "cors";
import express from "express";
import { router } from "./routes";

const app = express();

app.use(express.json());
app.use(express.text({ type: ["application/sdp", "text/plain"] }));
app.use(cors());
app.use(router);

app.listen(3001, () => {
  console.log("Server is running on http://localhost:3001");
});
