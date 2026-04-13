// Tokenizer helper using the official `tiktoken` package only.
// Throws if `tiktoken` cannot be loaded or initialized.
// Returns `{ count }`.

export const countTokens = async (text: string, model = "gpt-4o") => {
  const mod = await import("tiktoken");

  type Encoder = {
    encode: (input: string) => { length: number };
    free?: () => void;
  };

  type TiktokenModule = {
    encoding_for_model?: (model: string) => Encoder;
    get_encoding?: (name: string) => Encoder;
  };

  const typedMod = mod as unknown as TiktokenModule;
  const encoding_for_model =
    typedMod.encoding_for_model ?? typedMod.get_encoding;

  if (typeof encoding_for_model !== "function") {
    throw new Error(
      "tiktoken does not expose encoding_for_model or get_encoding",
    );
  }

  let encoder: Encoder;
  try {
    encoder = encoding_for_model(model);
  } catch (error) {
    if (typeof typedMod.get_encoding === "function") {
      encoder = typedMod.get_encoding("gpt2");
    } else {
      throw error;
    }
  }

  if (!encoder || typeof encoder.encode !== "function") {
    throw new Error("Failed to create tiktoken encoder");
  }

  const tokens = encoder.encode(text);
  const count = tokens.length;
  if (typeof encoder.free === "function") {
    encoder.free();
  }
  return { count };
};
