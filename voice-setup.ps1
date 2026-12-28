$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force data/voice | Out-Null
function Get-VoiceFile($url,$path,$digest){
 curl.exe -fLsS --retry 2 --max-time 180 $url -o "$path.part"
 if($LASTEXITCODE -or (Get-FileHash "$path.part" -Algorithm SHA256).Hash -ne $digest){throw "Failed verification $path"}
 Move-Item -Force -LiteralPath "$path.part" -Destination $path
}
Get-VoiceFile 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' 'data/voice/bin.zip' 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
Expand-Archive -Force data/voice/bin.zip data/voice
$metadata=curl.exe -fsSL 'https://huggingface.co/api/models/ggerganov/whisper.cpp?blobs=true' | ConvertFrom-Json
$digest=($metadata.siblings | Where-Object rfilename -eq 'ggml-tiny.en.bin').lfs.sha256
if(!$digest){throw 'Missing upstream model digest'}
Get-VoiceFile 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin' 'data/voice/tiny.bin' $digest
