/** Κατεβάζει το blob με το όνομα που δίνεται, χωρίς χαρακτήρες που δεν δέχονται τα Windows. */
export function saveFile(blob: Blob, name: string, extension: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}.${extension}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
