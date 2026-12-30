// The words that name this computer and its parts. Pure: the screens pass the desktop's platform, the engine its own.

export type DeviceWords = ReturnType<typeof wordsFor>

/** `platform` is Node's name; anything but darwin keeps the words Keepfin has always used. */
export function wordsFor(platform?: string) {
  const mac = platform === 'darwin'
  return {
    mac,
    /** "PC" or "Mac". */
    pc: mac ? 'Mac' : 'PC',
    thisPc: mac ? 'this Mac' : 'this PC',
    ThisPc: mac ? 'This Mac' : 'This PC',
    system: mac ? 'macOS' : 'Windows',
    /** The system's bin, used as "the …". Keepfin's own trash is a different thing. */
    bin: mac ? 'Mac’s Trash' : 'Recycle Bin',
    fileManager: mac ? 'Finder' : 'File Explorer',
  }
}
