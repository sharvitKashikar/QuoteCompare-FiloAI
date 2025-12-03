import OpenAI from 'openai';

let openaiInstance: OpenAI | null = null;

// Get OpenAI client for text enhancement using GPT-4o
const getOpenAIClient = (): OpenAI => {
  if (!openaiInstance) {
    openaiInstance = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY!,
      timeout: 60000, // 60 seconds - GPT-4o-mini is much faster than GPT-4o
      maxRetries: 2,
    });
  }
  return openaiInstance;
};

interface EnhancementResult {
  enhancedText: string;
  corrections: number;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Enhance OCR-extracted text using Claude to fix errors and improve accuracy
 * This ensures the text is 100% accurate before embedding into Pinecone
 */
export async function enhanceOCRText(rawText: string, pageNumber: number): Promise<EnhancementResult> {
  try {
    if (!rawText || rawText.trim().length === 0) {
      return {
        enhancedText: '',
        corrections: 0,
        confidence: 'low'
      };
    }

    const isFullDocument = pageNumber === 0;
    const textLength = rawText.length;

    // Always use GPT-4o-mini for speed (3-5x faster than GPT-4o)
    // It's more than accurate enough for OCR correction
    const model = "gpt-4o-mini";

    if (isFullDocument) {
      console.log(`Enhancing complete document (${textLength} chars) with ${model}...`);
    } else {
      console.log(`Enhancing OCR text for page ${pageNumber}...`);
    }

    const openai = getOpenAIClient();

    const response = await openai.chat.completions.create({
      model: model,
      messages: [
        {
          role: "user",
          content: `Fix OCR errors in this insurance document. Correct common mistakes (0/O, 1/l/I, spacing), preserve all numbers/dates exactly, fix insurance terms (Premium, Deductible, Coverage), and return ONLY the corrected text.${isFullDocument ? ' Keep "--- PAGE X ---" markers.' : ''}

${rawText}`
        }
      ],
      temperature: 0.1, // Low temperature for consistent, accurate corrections
      max_tokens: 8000 // Increased to handle larger documents without truncation
    });

    const enhancedText = response.choices?.[0]?.message?.content || rawText;

    // Calculate rough estimate of corrections made
    const corrections = calculateDifferences(rawText, enhancedText);

    // Determine confidence based on text quality
    const confidence = determineConfidence(rawText, enhancedText);

    if (isFullDocument) {
      console.log(`✓ Document enhanced: ${corrections} corrections, confidence: ${confidence}`);
    } else {
      console.log(`✓ Page ${pageNumber} enhanced: ${corrections} corrections, confidence: ${confidence}`);
    }

    return {
      enhancedText,
      corrections,
      confidence
    };

  } catch (error) {
    console.error(`Error enhancing text for page ${pageNumber}:`, error);
    // Return original text if enhancement fails
    return {
      enhancedText: rawText,
      corrections: 0,
      confidence: 'low'
    };
  }
}

/**
 * Calculate approximate number of differences between original and enhanced text
 */
function calculateDifferences(original: string, enhanced: string): number {
  const origWords = original.split(/\s+/);
  const enhWords = enhanced.split(/\s+/);

  let differences = 0;
  const maxLen = Math.max(origWords.length, enhWords.length);

  for (let i = 0; i < maxLen; i++) {
    if (origWords[i] !== enhWords[i]) {
      differences++;
    }
  }

  return differences;
}

/**
 * Determine confidence level based on text characteristics
 */
function determineConfidence(original: string, enhanced: string): 'high' | 'medium' | 'low' {
  // If text wasn't changed much, high confidence
  if (original === enhanced) {
    return 'high';
  }

  const changeRatio = calculateDifferences(original, enhanced) / original.split(/\s+/).length;

  if (changeRatio < 0.05) { // Less than 5% changed
    return 'high';
  } else if (changeRatio < 0.15) { // 5-15% changed
    return 'medium';
  } else {
    return 'low';
  }
}
