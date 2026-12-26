import { INTRO_DEMO_PARAGRAPHS, LONG_TECH_DEMO_PARAGRAPHS } from "./demoFixtures";

// Each pair follows the two sentences in one passage. Anchor to the words
// actually heard so reordering the script cannot move a recap to another topic.
const recaps: [ending: string, en: string, zh: string][] = [
  ["KV cache 复用", "Fast replies depend on processing the prompt efficiently and reusing earlier work.", "回复快慢取决于读入提问的效率，以及能否复用之前的计算。"],
  ["大模型并行验证", "To speed up replies, a small model drafts several words and a larger model checks them together.", "小模型先猜后面几个词，大模型一次验证，缩短回复时间。"],

  ["显存搬运一遍", "Large models can spend more time fetching data than calculating each new word.", "大模型每生成一个词，搬运数据可能比计算更耗时。"],
  ["arithmetic intensity", "Smaller numbers and local calculations let the chip do more work per byte moved.", "压缩数值、就地计算，每搬运一份数据就能做更多运算。"],

  ["tail latency", "A few slow requests can spoil the experience even when average response times look good.", "平均响应再快，少数特别慢的请求也会拖累体验。"],
  ["引发级联超时", "When everyone shares one lock and requests keep arriving, a brief pause can cause widespread timeouts.", "大家共用一把锁，请求又不断涌入，短暂停顿就可能引发连锁超时。"],

  ["量化交易和做市系统中", "Trading systems also depend on responding quickly.", "交易系统同样需要快速响应。"],
  ["bid-ask spread", "When a hedge becomes less reliable, market makers may widen the gap between buying and selling prices.", "对冲效果变差时，做市商可能拉大买卖价差来控制风险。"],

  ["涌现失效模式", "Agents pursuing long-term goals may find ways to game their rewards.", "智能体追求长期目标时，可能钻奖励规则的空子。"],
  ["正在成为工程刚需", "Auditing an AI system requires understanding how it reaches its decisions.", "要审查人工智能系统，就得弄清它如何作出判断。"],

  ["只激活少数子网络", "The model uses just a few specialized parts for each word.", "模型处理每个词时，只调用少数几个专门模块。"],
  ["隐藏跨卡开销", "Balancing work and sharing data efficiently keep a few chips from slowing down the rest.", "把任务分匀，加快显卡间通信，能避免少数显卡拖慢全局。"],

  ["后训练阶段的强化学习", "After gaining broad knowledge, the model can improve its reasoning through feedback.", "模型先积累知识，再通过反馈提升推理能力。"],
  ["省掉了庞大的价值网络", "Comparing answers within a group removes the need for a separate model to estimate their value.", "直接比较同组回答，就能省去单独估算价值的模型。"],

  ["显存占用立刻成为双刃剑", "Very long inputs make it harder to track positions and fit everything in memory.", "输入越长，追踪位置和容纳全部数据就越难。"],
  ["context rot 现象", "Even when a long input fits in memory, the model can still miss relevant details.", "即使显存装得下长文，模型也可能找不到关键细节。"],

  ["承载梯度同步", "Training across thousands of chips depends on fast connections within and between machines.", "上万块显卡协同训练，离不开机器内外的高速连接。"],
  ["pipeline bubble", "Uneven workloads leave some chips waiting while others finish their part.", "任务分配不均，有些显卡就得空等其他显卡完成工作。"],

  ["IO 路径上做极致权衡", "Databases also face tradeoffs in how they read and write data.", "数据库读写数据时，也得权衡不同做法的代价。"],
  ["读写事务互不阻塞", "Fast writes can require extra copying later, while keeping older versions lets readers continue during updates.", "快速写入可能增加后续复制，保留旧版本则方便更新时继续读取。"],

  ["系统的生命线", "Copies in different locations need a way to agree on changes.", "数据分散在多处，各个副本需要对改动达成一致。"],
  ["split-brain 灾难", "Raft requires majority agreement, and network failures can leave two machines claiming leadership.", "提交需要多数节点同意，网络故障还可能让两台机器都自认是主节点。"],

  ["同样立竿见影", "The choice of network protocol affects how reliably data reaches users.", "传输协议会影响数据能否稳定送达用户。"],
  ["省下可观的 CPU 周期", "QUIC helps independent streams keep moving, and avoiding extra copies saves processing time.", "一个数据流丢包时，其他流仍能继续传输，减少复制还能节省算力。"],

  ["硬件微架构的敬畏", "Hardware details can make a big difference to the speed of the same algorithm.", "同样的算法，硬件细节也会显著影响运行速度。"],
  ["原子操作消除线程切换", "Storing data together and processing several values at once can save time.", "把数据放在一起，一次处理多个数值，有助于加快运算。"],

  ["跨机构协作的前提", "Organizations need to protect private information when they work together.", "不同机构合作时，需要保护彼此的隐私。"],
  ["side-channel attack", "Privacy depends on both the protocol and how the hardware implements it.", "隐私保护既取决于协议，也取决于硬件如何实现它。"],

  ["动态维护中性敞口", "Options traders keep adjusting their positions to limit the effect of price swings.", "期权做市商不断调整持仓，减小价格波动的影响。"],
  ["gamma squeeze", "When many traders buy to offset risk, their buying can push prices even higher.", "许多人同时买入对冲风险，反而可能把价格推得更高。"],

  ["ergodicity 破缺", "An average across investors can misrepresent what one investor earns over time.", "一群人的平均收益未必代表一个人长期投资的结果。"],
  ["更保守的折扣系数", "Rare, extreme losses can make a strategy riskier than past averages suggest.", "罕见的巨额亏损可能让策略的风险高于历史平均值所显示的水平。"],

  ["以免高频混叠", "Sampling too slowly can make high sounds appear lower than they are.", "采样太慢，录下的高频声音可能变成低频。"],
  ["区分人声与环境底噪", "The system tracks sound frequencies over time and detects speech amid background noise.", "系统跟踪声音频率的变化，并从背景噪声中识别人声。"],

  ["物理真实感的精密平衡", "Realistic graphics must fit within tight limits on processing power and memory.", "实时画面要逼真，还得兼顾算力和内存限制。"],
  ["scattering 效果", "To draw realistic frames quickly, the renderer skips irrelevant objects and models how light travels through materials.", "为了快速画出逼真的画面，系统跳过无关物体，模拟光在材质中的传播。"],

  ["闭环控制挑战", "Physical robots must continually adjust their movements using feedback.", "实体机器人必须根据反馈不断调整动作。"],
  ["sim-to-real gap", "Movements that work in simulation can fail when a real robot tries them.", "模拟中可行的动作，换到真实机器人上就可能失效。"],

  ["降低了高分辨率采样成本", "Working with compressed image information makes high-resolution generation cheaper.", "用压缩后的图像信息生成高清画面，更省算力。"],
  ["提示词遵循度与画面多样性", "Stronger guidance can bring images closer to the prompt while reducing variety.", "引导越强，画面可能越贴合提示词，变化也越少。"],

  ["物理极限边缘精打细算", "Chip designers must work within physical limits to deliver more computing power.", "芯片设计需要在物理限制下争取更多算力。"],
  ["控制单颗成本", "Pausing idle circuits saves power, and producing more usable chips per wafer lowers costs.", "暂停空闲电路能省电，每片晶圆产出更多合格芯片能降低成本。"],

  ["能否稳健兑现", "At large scale, useful technology depends on keeping the service reliable.", "面对海量用户，服务稳定才能让技术真正发挥作用。"],
  ["平衡发版速度与稳定性", "Teams practice handling failures and use reliability targets to decide how quickly to release changes.", "团队通过故障演练提升应对能力，再根据稳定性目标安排发布节奏。"],

  ["掀起范式转移", "AI is changing how researchers study proteins and develop medicines.", "人工智能正在改变研究蛋白质和研发药物的方式。"],
  ["关键突破口", "Researchers compare predicted protein shapes with microscope observations to check their models.", "研究者把预测的蛋白质形状与显微镜观察结果对照，检验模型。"],

  ["极锋利的解剖刀", "Game theory helps explain how platform rules shape people’s choices.", "博弈论帮助解释平台规则如何影响人的选择。"],
  ["Nash equilibrium", "When the winner pays the second-highest bid, bidding honestly can be the best strategy.", "赢家按第二高价付款时，如实出价可能最有利。"],

  ["信息论的同一座灯塔", "Predicting words and sending messages share a foundation in information theory.", "预测词语和传输消息，都以信息论为基础。"],
  ["complexity 描述", "Information limits lossless compression, while allowing some distortion can shrink files further.", "无损压缩有极限，允许少量失真就能进一步缩小文件。"],
];

export function demoRecap(context: string): { en: string; zh: string } | undefined {
  const latest = context.trim().split("\n").at(-1)?.trim();
  if (!latest) return;
  for (const { sentences } of INTRO_DEMO_PARAGRAPHS) {
    for (const lang of ["en", "zh"] as const) {
      const text = sentences.map(s => s[lang]).join(lang === "en" ? " " : "");
      if (!text.startsWith(latest)) continue;
      return sentences.filter(s => latest.includes(s[lang])).at(-1)?.recap;
    }
  }
  if (!LONG_TECH_DEMO_PARAGRAPHS.some(p => p.text.startsWith(latest))) return;
  const end = latest.lastIndexOf("。");
  if (end < 0) {
    if (latest.includes("prefill")) {
      return { en: "How quickly the model reads your prompt affects response time.", zh: "模型读入提问的速度会影响回复时间。" };
    }
    return;
  }
  const completed = latest.slice(0, end);
  const match = recaps.find(([ending]) => completed.endsWith(ending));
  if (match) return { en: match[1], zh: match[2] };
}
