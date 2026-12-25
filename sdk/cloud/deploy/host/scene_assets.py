"""One set of checksummed OpenCV Zoo assets for the image and the isolated benchmark."""
from pathlib import Path
import shlex

MODELS = {
    "yunet": ("face_detection_yunet/face_detection_yunet_2023mar", "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "pphumanseg": ("human_segmentation_pphumanseg/human_segmentation_pphumanseg_2023mar", "552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24"),
    "yolox_s": ("object_detection_yolox/object_detection_yolox_2022nov", "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063"),
    "ppocr_det": ("text_detection_ppocr/text_detection_en_ppocrv3_2023may", "03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587"),
}

def fetch_command(folder="/opt", verify="sha256sum -c"):
    lines = ["set -e"]
    for name, (path, digest) in MODELS.items():
        dest = str(Path(folder) / (name + ".onnx"))
        lines.append(f"curl -fsSL --retry 2 -o {shlex.quote(dest)} https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/{path}.onnx")
        lines.append("echo " + shlex.quote(digest + "  " + dest) + " | " + verify)
    return "; ".join(lines)

if __name__ == "__main__":
    import subprocess, sys
    subprocess.run(["sh", "-c", fetch_command(sys.argv[1], "shasum -a 256 -c" if sys.platform == "darwin" else "sha256sum -c")], check=True)
