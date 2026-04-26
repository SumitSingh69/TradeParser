import { Request, Response } from "express";
import fs from "fs";
import { parseCSV } from "../services/tradeParserService";

interface MulterRequest extends Request {
  file?: Express.Multer.File;
}

export const parseFile = (req: MulterRequest, res: Response) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const file = req.file;

  try {
    const csvText = fs.readFileSync(file.path, "utf-8");
    const result = parseCSV(csvText); 
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "CSV parsing failed" });
  } finally {
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  }
};