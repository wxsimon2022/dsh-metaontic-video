# <img src="https://ai.mybfs.cn/promo/readme-title-en.svg" width="840" height="44" alt="dsh-metaontic-video · DeepSeek Harness AI Video &amp; Image Creation Plugin" />

[简体中文](./README.md)

[![DSH Insights health](https://dsh-insights.com/badge/wxsimon2022/dsh-metaontic-video.svg)](https://dsh-insights.com/p/wxsimon2022/dsh-metaontic-video/?utm_source=badge&utm_medium=readme&utm_campaign=wxsimon2022/dsh-metaontic-video)

MetaOnticVideo is an AI video and image creation plugin for DeepSeek Harness (DSH). It helps solo creators and small teams turn ideas or reference material into finished videos and images. Video workflows review the script, storyboard, and cost estimate before generating, extending, and merging clips; image workflows create from text or edit one source image, with a preview before optional high-resolution output.

## What it does

- **Video creation**: move from idea, script, and storyboard to text-to-video, image-to-video, segmented continuation, and local merging. Get genre-specific direction, compare camera instructions with the storyboard, review sampled frames and scene changes locally, and locate issues by segment. After reviewing a replacement clip, export a new cut locally while keeping the original. Chat does not create a canvas automatically. The canvas supports timeline review, version comparison and individual retakes. Find finished clips in Outputs.
- **Workflow canvas**　Start with text or a character. Review storyboard images and adjust timing, order and motion before creating video drafts, or add the full workflow at once. Drafts reuse available images and connect multiple shots to a merge node. Adding drafts does not submit generation jobs.
- **Image creation**: generate from a description or edit one source image in 7 aspect ratios, starting with an approximately 1K preview and optional approximately 2K output.

Scripts, images, and videos use the text, image, and video models configured in plugin settings. Regular chat still uses the Harness session model. Text script calls are billed by actual provider usage without a separate approval prompt; video production still requires review and cost confirmation.

Image and video generation is billed by your provider, with cost confirmation before generation.

## Online installation

Enter the package name `dsh-metaontic-video` ([View on npm](https://www.npmjs.com/package/dsh-metaontic-video)) in Harness → Plugins → Add plugin. DSH automatically prefers the China mirror for mainland China networks. Windows and macOS use the same package.

GitHub fallback:

```text
https://github.com/wxsimon2022/dsh-metaontic-video/releases/latest/download/metaontic-video.tgz
```

## Get started

1. Open plugin settings, choose **MetaOntic AI**, enter your API key and save.
2. In a conversation, choose **视频创作助手** (Video Creation Assistant) or **图片创作助手** (Image Creation Assistant), then describe the task or add reference images.
3. Follow the assistant's review flow and confirm costs: videos start with a complete plan, while images start with a preview.

Example: “Make a 30-second vertical 720P video showing a peaceful lake at dawn.”

## Links

[Website & user guide](https://ai.mybfs.cn) · [AI-readable product summary](https://ai.mybfs.cn/llms.txt) · [Issues](https://github.com/wxsimon2022/dsh-metaontic-video/issues) · [Changelog](./CHANGELOG.md) · [Development](./docs/engineering/development.md) · [Source license: no modifications or source sales](./LICENSE)
