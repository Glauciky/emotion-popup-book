"""在临时目录启动本地服务，模拟云端，不读取密钥，不产生费用。"""
import base64
import io
import json
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import requests
import uvicorn
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.books import ASSETS, STAGES
from backend.main import create_app


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name).resolve()
        shutil.copytree(ASSETS / "presets", cls.root / "presets")
        server = uvicorn.Server(uvicorn.Config(create_app(cls.root), log_level="error"))
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        cls.base = f"http://127.0.0.1:{sock.getsockname()[1]}"
        thread = threading.Thread(target=server.run, kwargs={"sockets":[sock]}, daemon=True)
        thread.start()
        cls.addClassCleanup(thread.join, 5)
        cls.addClassCleanup(setattr, server, "should_exit", True)
        for _ in range(200):
            if server.started:
                break
            time.sleep(.025)
        else:
            raise RuntimeError("测试服务启动失败")

    def setUp(self):
        self.client = requests.Session()
        self.client.trust_env = False
        self.addCleanup(self.client.close)
        self.config = {}
        for service in ("LLM", "IMAGE"):
            self.config.update({service + "_API_KEY":"fake", service + "_MODEL":"model",
                                service + "_BASE_URL":"https://example.invalid/v1"})
        fake = patch("backend.cloud.settings", return_value=self.config)
        fake.start()
        self.addCleanup(fake.stop)

    def get(self, path):
        return self.client.get(self.base + path, timeout=10)

    def post(self, text):
        return self.client.post(self.base + "/api/generate", timeout=30,
                                json={} if text is None else {"emotion_text":text})

    def check_images(self, book, kind):
        urls = {layer[key] for p in book["pages"] for layer in p["layers"]
                for key in ("image_url","depth_map_url") if key in layer}
        for url in urls:
            self.assertTrue(url.startswith(f"/api/assets/{kind}/{book['id']}/"))
            response = self.get(url)
            self.assertEqual(response.status_code, 200, url)
            self.assertEqual(response.headers["Content-Type"], "image/png")
            with Image.open(io.BytesIO(response.content)) as image:
                image.verify()

    def test_presets(self):
        self.assertEqual(self.get("/api/health").json(), {"status":"ok"})
        items = self.get("/api/presets").json()["presets"]
        self.assertTrue({"mock_book","breath","harbor","sunshower"} <= {p["id"] for p in items})
        for item in items:
            book = self.get("/api/presets/"+item["id"]).json()
            self.assertEqual(item, {k:book[k] for k in ("id","title","theme")})
            self.check_images(book,"presets")
        for path, status in [("presets/a.b",400),("presets/absent",404),
                             ("assets/presets/absent.png",404),("assets/presets/%2E%2E/secret",404)]:
            self.assertEqual(self.get("/api/"+path).status_code,status)

    def test_bad_book(self):
        with tempfile.TemporaryDirectory(dir=self.root/"presets") as tmp:
            folder = Path(tmp)
            shutil.copytree(self.root/"presets"/"mock_book",folder,dirs_exist_ok=True)
            file = folder/"book.json"
            data = json.loads(file.read_text(encoding="utf8"))
            data["id"] = folder.name
            layer = data["pages"][0]["layers"][0]
            del layer["depth_map_url"]
            layer["image_url"] = "./layers/p1_bg.png"
            url = "/api/presets/"+folder.name
            file.write_text(json.dumps(data))
            self.assertNotIn("depth_map_url",self.get(url).json()["pages"][0]["layers"][0])
            for bad in ["../mock_book/book.json","absent.png","/root.png","layers\\p1_bg.png"]:
                layer["image_url"] = bad
                file.write_text(json.dumps(data))
                self.assertEqual(self.get(url).status_code,500)
            file.write_text("{}")
            self.assertEqual(self.get(url).status_code,500)

    def test_input(self):
        self.config.clear()
        for val in (None,42,"  ","字"*501):
            self.assertEqual(self.post(val).status_code,422)
        self.assertEqual(self.post(" " + "字"*500 + " ").status_code,503)

    def story(self):
        pages = [dict(page=i,stage=s,text="听海",scene="海面",
                      palette=dict(bg="#123456",accent="#abcdef"),
                      emotion_va=dict(valence=.5,arousal=.4)) for i,s in enumerate(STAGES,1)]
        text = json.dumps(dict(title="潮汐",theme="放松",character="小船",pages=pages))
        return Mock(**{"json.return_value":{"choices":[{"message":{"content":text}}]}})

    @patch("backend.cloud.requests.post")
    def test_generated(self, post):
        image = (self.root/"presets/mock_book/layers/p1_bg.png").read_bytes()
        item = dict(b64_json=base64.b64encode(image).decode())
        post.side_effect = [self.story()] + [Mock(**{"json.return_value":{"data":[item]}})]*4
        response = self.post(" 听海 ")
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(post.call_count,5)
        book = response.json()
        self.check_images(book,"generated")
        disk = json.loads((self.root/"generated"/book["id"]/"book.json").read_text(encoding="utf8"))
        self.assertEqual(disk["pages"][0]["layers"][0]["image_url"],"layers/p1_bg.png")
        self.assertNotIn(book["id"],self.get("/api/presets").text)

    @patch("backend.cloud.requests.post")
    def test_failures(self,post):
        before = list((self.root/"generated").iterdir())
        empty = Mock(**{"json.return_value":{}})
        for calls,code in [([self.story(),requests.Timeout()],504),([empty],502),
                           ([self.story(),empty],502)]:
            post.side_effect = calls
            self.assertEqual(self.post("测试").status_code,code)
            self.assertEqual(list((self.root/"generated").iterdir()),before)
            self.assertFalse(list(self.root.glob(".building-*")))


if __name__ == "__main__":
    unittest.main(verbosity=2)
