import pdf2pic from 'pdf2pic';
import OpenAI from 'openai';
import fs from 'fs/promises';
import path from 'path';
import { enhanceOCRText } from './textEnhancer';

let openrouterInstance: OpenAI | null = null;

// Ensure backup directory exists
async function ensureBackupDir() {
  const backupDir = path.join(process.cwd(), 'temp', 'pdf-images-backup');
  try {
    await fs.mkdir(backupDir, { recursive: true });
  } catch (error) {
    console.error('Error creating backup directory:', error);
  }
  return backupDir;
}

// Get OpenRouter client configured for Mistral Pixtral
const getOpenRouterClient = (): OpenAI => {
  if (!openrouterInstance) {
    openrouterInstance = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY!,
      timeout: 120000, // 2 minutes timeout for OCR requests
      maxRetries: 2, // Retry failed requests
      defaultHeaders: {
        'HTTP-Referer': 'https://github.com/yourusername/quotecompare',
        'X-Title': 'Insurance Quote Comparison App',
      }
    });
  }
  return openrouterInstance;
};

interface PDFProcessingResult {
  text: string;
  pageNumber: number;
  imageBuffer?: Buffer;
}

export async function processPDFWithOCR(filePath: string): Promise<PDFProcessingResult[]> {
  try {
    // Ensure temp directory exists
    const tempDir = path.join(process.cwd(), 'temp');
    await fs.mkdir(tempDir, { recursive: true });

    const convert = pdf2pic.fromPath(filePath, {
      density: 300,
      saveFilename: "untitled",
      savePath: tempDir,
      format: "png",
      width: 2048,
      height: 2048
    });

    const openrouter = getOpenRouterClient();
    const backupDir = await ensureBackupDir();

    console.log('\n==========================================');
    console.log('PDF PROCESSING PIPELINE - OPTIMIZED');
    console.log('Phase 1: OCR Extraction (All Pages)');
    console.log('Phase 2: Text Enhancement (Complete Document)');
    console.log('==========================================\n');

    const pages = await convert.bulk(-1);
    console.log(`Total pages to process: ${pages.length}\n`);

    // PHASE 1: Extract raw OCR text from all pages
    console.log('=== PHASE 1: OCR EXTRACTION ===\n');
    const rawExtractions: Array<{ text: string; pageNumber: number; imageBuffer: Buffer; imagePath: string }> = [];

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page || !page.path) continue;

      try {
        const imageBuffer = await fs.readFile(page.path);
        const base64Image = imageBuffer.toString('base64');

        console.log(`Extracting page ${i + 1}/${pages.length}...`);

        // Retry logic with exponential backoff
        let extractedText = '';
        let retries = 0;
        const maxRetries = 3;

        while (retries < maxRetries) {
          try {
            const response = await openrouter.chat.completions.create({
              model: "mistralai/pixtral-12b",
              messages: [
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: "Extract all text from this insurance quote document image. Include all details about premiums, deductibles, coverage limits, policy numbers, and any other relevant information. Return only the text content."
                    },
                    {
                      type: "image_url",
                      image_url: {
                        url: `data:image/png;base64,${base64Image}`
                      }
                    }
                  ]
                }
              ]
            });

            extractedText = response.choices?.[0]?.message?.content || '';
            break; // Success, exit retry loop

          } catch (apiError: any) {
            retries++;
            if (retries >= maxRetries) {
              throw apiError; // Give up after max retries
            }

            const waitTime = Math.min(1000 * Math.pow(2, retries), 10000); // Exponential backoff, max 10s
            console.log(`  ⚠ Retry ${retries}/${maxRetries} for page ${i + 1} after ${waitTime}ms...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
          }
        }

        console.log(`✓ Page ${i + 1}: ${extractedText.length} characters extracted`);

        rawExtractions.push({
          text: extractedText,
          pageNumber: i + 1,
          imageBuffer,
          imagePath: page.path
        });

        // Add small delay between requests to avoid rate limiting (except last page)
        if (i < pages.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 500)); // 500ms delay
        }

      } catch (pageError: any) {
        console.error(`✗ Error extracting page ${i + 1}:`, pageError.message || pageError);
        rawExtractions.push({
          text: '',
          pageNumber: i + 1,
          imageBuffer: Buffer.from(''),
          imagePath: page.path
        });
      }
    }

    // Combine all raw text
    const combinedRawText = rawExtractions
      .map(r => `--- PAGE ${r.pageNumber} ---\n${r.text}`)
      .join('\n\n');

    const totalRawChars = combinedRawText.length;
    console.log(`\n✓ OCR extraction complete: ${totalRawChars} total characters\n`);

    // PHASE 2: Enhance the complete document text
    console.log('=== PHASE 2: TEXT ENHANCEMENT ===\n');
    console.log('Enhancing complete document with GPT-4o...');
    const enhancementResult = await enhanceOCRText(combinedRawText, 0); // 0 = full document

    console.log(`✓ Enhancement complete!`);
    console.log(`  Corrections made: ${enhancementResult.corrections}`);
    console.log(`  Confidence level: ${enhancementResult.confidence}`);
    console.log(`  Final text length: ${enhancementResult.enhancedText.length} characters\n`);

    // PHASE 3: Split enhanced text back into pages and save backups
    console.log('=== PHASE 3: FINALIZATION ===\n');
    const enhancedPages = enhancementResult.enhancedText.split(/--- PAGE \d+ ---/);
    const results: PDFProcessingResult[] = [];

    for (let i = 0; i < rawExtractions.length; i++) {
      const rawExtraction = rawExtractions[i];
      if (!rawExtraction) continue;

      const enhancedText = enhancedPages[i + 1]?.trim() || rawExtraction.text; // +1 because split creates empty first element

      results.push({
        text: enhancedText,
        pageNumber: rawExtraction.pageNumber,
        imageBuffer: rawExtraction.imageBuffer
      });

      // Save image to backup folder
      const timestamp = Date.now();
      const fileName = path.basename(filePath, path.extname(filePath));
      const backupFileName = `${fileName}_page${rawExtraction.pageNumber}_${timestamp}.png`;
      const backupPath = path.join(backupDir, backupFileName);

      await fs.copyFile(rawExtraction.imagePath, backupPath);
      console.log(`✓ Page ${rawExtraction.pageNumber} backed up: ${backupFileName}`);

      // Delete temp file
      await fs.unlink(rawExtraction.imagePath);
    }

    // Summary
    const successfulPages = results.filter(r => r.text.length > 0).length;
    console.log('\n==========================================');
    console.log('PDF PROCESSING COMPLETE');
    console.log(`Total pages: ${results.length}`);
    console.log(`Successful: ${successfulPages}`);
    console.log(`Total corrections: ${enhancementResult.corrections}`);
    console.log(`Confidence: ${enhancementResult.confidence}`);
    console.log('==========================================\n');

    return results;

  } catch (error) {
    console.error('Error processing PDF with OCR:', error);
    throw error;
  }
}

export async function extractTextFromPDF(filePath: string): Promise<string> {
  const results = await processPDFWithOCR(filePath);
  return results.map(result => result.text).join('\n\n');
}
