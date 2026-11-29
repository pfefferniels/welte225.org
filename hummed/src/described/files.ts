// Fetching the site's files, and saying why something failed.

/** A file's response; an error where it is not there. */
export async function fetched(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

/** A file's text. */
export const fetchedText = async (url: string): Promise<string> => (await fetched(url)).text();

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
