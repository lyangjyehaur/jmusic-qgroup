// Check JavaScript compatibility with the Babel and parser bundled in WeChat.
const { readFileSync, readdirSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const root = process.argv[2]
const ts = require(process.argv[3])
const bundled = '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar/node_modules/'
const babel = require(bundled + '@babel/core')
const preset = require(bundled + '@babel/preset-env')
const acorn = require(bundled + 'acorn')
const project = JSON.parse(readFileSync(join(root, 'project.config.json'), 'utf8'))
const privatePath = join(root, 'project.private.config.json')
const privateProject = existsSync(privatePath) ? JSON.parse(readFileSync(privatePath, 'utf8')) : {}
const settings = { ...project.setting, ...privateProject.setting }
if (settings.es6 !== true || settings.enhance !== true) {
  throw Error('预览上传需要启用 es6 和 enhance，避免 TypeScript 输出保留不受支持的语法')
}
const config = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'))
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options
let files = 0
function check(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) check(file)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      const input = ts.transpileModule(readFileSync(file, 'utf8'), {
        compilerOptions: options, fileName: file,
      }).outputText
      const output = babel.transformSync(input, {
        filename: file, babelrc: false, configFile: false, sourceType: 'script',
        presets: [[preset, { targets: { ie: '11' }, modules: false }]],
      }).code
      try { acorn.parse(output, { ecmaVersion: 5, sourceType: 'script' }) }
      catch (error) { throw Error(`${file}: ${error.message}`) }
      files++
    }
  }
}
check(join(root, 'miniprogram'))
console.log(JSON.stringify({
  compiler: 'WeChat bundled Babel; ES5 syntax compatibility', files, passed: true,
  actualPreviewUploadVerified: false,
}))
