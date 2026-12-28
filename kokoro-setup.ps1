$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -Force -ItemType Directory data/kokoro/onnx | Out-Null
curl.exe -fsSL 'https://huggingface.co/api/models/onnx-community/Kokoro-82M-v1.0-ONNX?blobs=true' -o data/kokoro-index.json
if($LASTEXITCODE){throw 'Failed to fetch model metadata'}
$info=Get-Content data/kokoro-index.json -Raw|ConvertFrom-Json
foreach($name in 'config.json','tokenizer.json','tokenizer_config.json','onnx/model_quantized.onnx'){
 $file="data/kokoro/$name"
 $spec=$info.siblings|Where-Object rfilename -eq $name
 curl.exe -fsSL --retry 2 --max-time 180 "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/$($info.sha)/$name" -o "$file.part"
 if($LASTEXITCODE -or (Get-Item "$file.part").Length -ne $spec.size){throw "Missing $name"}
 if($spec.lfs.sha256 -and (Get-FileHash "$file.part").Hash -ne $spec.lfs.sha256){throw 'Model checksum failed'}
 Move-Item -LiteralPath "$file.part" -Destination $file -Force
 Write-Output $name
}
