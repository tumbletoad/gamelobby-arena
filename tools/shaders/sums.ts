// Finds sums that a loop begins anew in every round. three.js sets a variable to nothing where it is first used. When that place is inside a loop, only the last round counts.

/** The place after the bracket that closes what is open at `from`. */
function close(code: string, from: number): number {
  let depth = 1
  while (depth && from < code.length) { const sign = code[from++]; if (sign === '{') depth++; else if (sign === '}') depth-- }
  return from
}
/** The names of all variables that a loop sets to a constant, adds to, and that the code after it needs. */
export function restarted(code: string): string[] {
  const found = new Set<string>()
  for (const { index } of code.matchAll(/\bfor\s*\(/g)) {
    // After it comes only the rest of the block that holds the loop. In a loop around it the next round begins anew by right.
    const from = code.indexOf('{', index) + 1, to = close(code, from), body = code.slice(from, to), after = code.slice(to, close(code, to))
    for (const [, name] of body.matchAll(/(?<![\w.])(\w+) = (?:vec[234]<f32>\(\s*)?-?[\d.]+(?:\s*,\s*-?[\d.]+)*\s*\)?;/g)) {
      const word = `(?<![\\w.])${name}(?!\\w)`, adds = new RegExp(`${word}(?:\\.\\w+)? = [^;]*${word}`)
      // The code after it often begins anew as well, and then even the last round is lost.
      if (!new RegExp(`(?:var|let) ${name}\\b`).test(body) && adds.test(body) && new RegExp(word).test(after)) found.add(name)
    }
  }
  return [...found]
}
/** Puts such an error into the first loop that adds to something and hands it on. */
export function restart(code: string): string {
  for (const { index } of code.matchAll(/\bfor\s*\(/g)) {
    const from = code.indexOf('{', index) + 1, name = code.slice(from).match(/(?<![\w.])(\w+) = \( \1 \+/)?.[1]
    const spoiled = `${code.slice(0, from)}\n${name} = vec3<f32>( 0.0, 0.0, 0.0 );${code.slice(from)}`
    if (name && restarted(spoiled).length > restarted(code).length) return spoiled
  }
  return code
}
