Zephyr update: Esoteric Lineages + cross-links

Drop these into the root of the zephyr repo (same folder as index.html), replacing the existing files:

  esoteric-lineages.html      NEW page, styled to match the World Religions Tree
  world-religions-tree.html   adds "Esoteric Lineages" header link, a link in the detail panel for
                              25 shared traditions, and #deep-links (e.g. /world-religions-tree.html#theosophy)
  index.html                  adds Esoteric Lineages to the Oracle group on the home page
  sitemap.xml                 adds the new page
  llms.txt                    lists both trees

backup-originals/ holds the versions these replace. Don't upload that folder.

Commit and push; Vercel deploys as usual.
