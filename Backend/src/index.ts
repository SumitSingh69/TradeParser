import express, { Request, Response } from 'express';
import cors from "cors";
import multer from "multer";

import { parseFile } from './controllers/parser';
const app = express();
const port = process.env.PORT || 3000;
app.use(
    cors({
      origin: "http://localhost:5173",
    })
  );


const upload = multer({ dest: 'uploads/' });


app.post('/api/upload', upload.single("file"), parseFile);

app.listen(port, () => {
  console.log(`[server]: Server is running at http://localhost:${port}`);
});
