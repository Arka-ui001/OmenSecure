// Rasterize the repository's actual shield, rather than inventing replacement art.
const fs = require('node:fs');
const path = require('node:path');
const {Resvg} = require('@resvg/resvg-js');
const svg = fs.readFileSync(path.join(__dirname,'../../frontend/public/favicon.svg'),'utf8').replace('viewBox="0 0 24 24"','viewBox="-4 -4 32 32"');
fs.writeFileSync(path.join(__dirname,'../assets/icon.png'),new Resvg(svg,{background:'#FCFCFA',fitTo:{mode:'width',value:1024}}).render().asPng());
