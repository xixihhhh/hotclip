/** The desktop, CLI and bundled MCP server embed the same four checked-in files. */
import weekly from "../../docs/recipes/weekly-recap.hotclip.json";
import podcast from "../../docs/recipes/podcast-dual-speaker.hotclip.json";
import gaming from "../../docs/recipes/gaming-facecam-pip.hotclip.json";
import course from "../../docs/recipes/course-chapter-reel.hotclip.json";
import { parseRecipe } from "./episode-recipes";

const originals = {
  "weekly-recap": weekly,
  "podcast-dual-speaker": podcast,
  "gaming-facecam-pip": gaming,
  "course-chapter-reel": course,
};

export const recipeLibrary = Object.entries(originals).map(([id, value]) => ({
  id, recipe: parseRecipe(JSON.stringify(value)),
}));

export function officialRecipeText(id: string): string | undefined {
  return Object.hasOwn(originals, id) ? JSON.stringify(originals[id as keyof typeof originals]) : undefined;
}
